/**
 * What somebody could once take from, or do to, somebody else - each of these
 * worked before it was closed: reading chats through a name its owner gave up,
 * collecting prizes with made-up accounts, getting past a block or a ban,
 * switching off another person's Product DNA, and double taps that counted twice.
 */
import assert from 'node:assert/strict';
import {
  C, P, fns, dist, repository, ctx, req, good, together, wins, check, later, seller, newBuyer, order, changeUser,
  listing, cart, claim, settle, now, passed,
} from './race-kit.mjs';

const M = await import(new URL('message-routes.js', fns));
const S = await import(new URL('social-routes.js', fns));
const D = await import(new URL('dna-routes.js', fns));
const Q = await import(new URL('quest-routes.js', fns));
const CU = await import(new URL('customer-routes.js', fns));
const PS = await import(new URL('power-sale-routes.js', fns));
const T = await import(new URL('template-routes.js', fns));
const { exportMineRoute } = await import(new URL('account-routes.js', fns));
const { reward, settlePlay } = await import(new URL('api/src/play.js', dist));
const { getPhotoStore } = await import(new URL('api/src/storage/index.js', dist));
const { photoDnaRecord } = await import(new URL('api/src/photo-dna-gate.js', dist));
const photos = await getPhotoStore();

const to = (route, who, params, body) => route(req({ headers: who?.headers ?? {}, params, body }), ctx);
let names = 0;
const named = async (who) => {
  names += 1;
  const username = `abuser${Date.now().toString(36).slice(-4)}${names}`;
  await good(to(M.setUsernameRoute, who, {}, { username }));
  return username;
};
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const photoBy = (who) => photos.upload(new Uint8Array(PNG), 'image/png', who.id);
const shopName = (await repository.getUserById(seller.id)).sellerProfile.username;
const postOf = async (who, body) => { const made = await good(to(S.createPostRoute, who, {}, body)); return made.post ?? made.card.post; };
const forumWith = async (mod, ...members) => repository.createForum({
  id: `frm_${mod.id}`, name: 'Test Room', description: '', createdBy: mod.id, postCount: 0, memberIds: [mod.id, ...members.map((one) => one.id)],
  createdAt: now(), updatedAt: now(),
});

console.log('Chats belong to accounts, not to names');
await check('a name somebody gave up opens none of their chats, and their own chats stay with them', 1, async () => {
  const [ana, bo, eve] = [await newBuyer(), await newBuyer(), await newBuyer()];
  const [old, boName] = [await named(ana), await named(bo)];
  await named(eve);
  await good(to(M.sendMessageRoute, ana, { handle: boName }, { body: 'My door code is 4821' }));
  await good(to(M.sendMessageRoute, bo, { handle: old }, { body: 'Thanks' }));
  await named(ana);
  await to(M.setUsernameRoute, eve, {}, { username: old });
  const seen = await to(M.threadRoute, eve, { handle: boName });
  assert.deepEqual(seen.jsonBody.messages ?? [], []);
  assert.equal((await good(to(M.inboxRoute, eve, {}))).threads.length, 0);
  assert.equal((await good(to(M.threadRoute, ana, { handle: boName }))).messages.length, 2, 'a new name costs its owner nothing');
});
await check('a shop somebody blocked stays blocked whoever writes for it', 1, async () => {
  const [staff, buyer] = [await newBuyer(), await newBuyer()];
  await named(staff);
  const handle = await named(buyer);
  const shop = await repository.getUserById(seller.id);
  shop.sellerProfile.managers = [...(shop.sellerProfile.managers ?? []), { userId: staff.id, permissions: ['posts', 'listings'], addedAt: now(), displayName: 'Staff' }];
  await repository.updateUser(shop);
  await good(to(M.sendMessageRoute, staff, { handle }, { body: 'Hello', as: shopName }));
  await good(to(M.blockRoute, buyer, { handle: shopName }, { block: true }));
  assert.equal((await to(M.sendMessageRoute, staff, { handle }, { body: 'Hello again', as: shopName })).status, 403);
});
await check('somebody blocked cannot reach the other by reacting', 1, async () => {
  const [pest, victim] = [await newBuyer(), await newBuyer()];
  const [pestName, victimName] = [await named(pest), await named(victim)];
  const { message } = await good(to(M.sendMessageRoute, victim, { handle: pestName }, { body: 'Hello' }));
  await good(to(M.blockRoute, victim, { handle: pestName }, { block: true }));
  assert.equal((await to(M.reactToMessageRoute, pest, { handle: victimName }, { messageId: message.id, kind: 'love' })).status, 403);
});

console.log('Prizes go to real people, once, and never go missing');
await check('two prizes won at the same moment are both kept', 6, async (round) => {
  const winner = await newBuyer();
  const give = (n) => reward(repository, winner.id, { credit: { id: `prz_${round}_${n}`, storeId: seller.id, storeName: 'Shop', amountMinor: 500, reason: 'x', link: '/' } });
  await Promise.all([give(1), give(2)]);
  assert.equal((await repository.getUserById(winner.id)).storeCredits.length, 2);
});
await check('a poll reward is paid to verified voters only', 1, async () => {
  const [real, madeUp] = [await newBuyer(), await newBuyer()];
  const account = await repository.getUserById(madeUp.id);
  await repository.updateUser({ ...account, verification: { ...account.verification, phone: 'unverified', proofs: {} } });
  const post = await postOf(seller, {
    body: 'Which one next?', reach: 'feed', as: shopName, storeId: seller.id,
    poll: { options: ['A', 'B'], closesInHours: 1, reward: { amountMinor: 5000, maxVoters: 1 } },
  });
  // The made-up account votes first: it does not use up the one reward either.
  for (const who of [madeUp, real]) await good(to(S.voteRoute, who, { channel: post.channelId, id: post.id }, { optionId: post.poll.options[0].id }));
  await repository.mutatePost(post.channelId, post.id, (current) => ({ ...current, poll: { ...current.poll, closesAt: new Date(Date.now() - 1000).toISOString() } }));
  await settlePlay([await repository.getPost(post.channelId, post.id)], repository);
  assert.equal((await repository.getUserById(madeUp.id)).storeCredits?.length ?? 0, 0);
  assert.equal((await repository.getUserById(real.id)).storeCredits.length, 1);
});

console.log('Forums');
await check('somebody banned cannot comment, react or vote there', 1, async () => {
  const [mod, out] = [await newBuyer(), await newBuyer()];
  const forum = await forumWith(mod, out);
  const post = await postOf(mod, { body: 'Hello room', forumId: forum.id });
  await good(to(S.moderateForumRoute, mod, { id: forum.id }, { action: 'ban', user: out.id }));
  const params = { channel: forum.id, id: post.id };
  assert.equal((await to(S.addPostCommentRoute, out, params, { body: 'Still here' })).status, 403);
  assert.equal((await to(S.reactRoute, out, params, { kind: 'love' })).status, 403);
});
await check('a moderator cannot warn somebody who was never there', 1, async () => {
  const [mod, stranger] = [await newBuyer(), await newBuyer()];
  const forum = await forumWith(mod);
  const before = (await repository.listNotifications(stranger.id, 50)).length;
  assert.equal((await to(S.moderateForumRoute, mod, { id: forum.id }, { action: 'warn', user: stranger.id, note: 'Buy this' })).status, 409);
  assert.equal((await repository.listNotifications(stranger.id, 50)).length, before);
});
await check('a question whose accepted answer is deleted is open again', 1, async () => {
  const [asker, helper] = [await newBuyer(), await newBuyer()];
  const post = await postOf(asker, { body: 'Which box is real?', reach: 'feed', question: true });
  const params = { channel: post.channelId, id: post.id };
  await good(to(S.addPostCommentRoute, helper, params, { body: 'The left one' }));
  const answer = (await repository.getPost(post.channelId, post.id)).comments[0];
  await good(to(S.acceptAnswerRoute, asker, params, { commentId: answer.id }));
  assert.equal((await repository.getPost(post.channelId, post.id)).question.acceptedId, answer.id);
  await good(to(S.deletePostCommentRoute, helper, { ...params, comment: answer.id }, {}));
  assert.equal((await repository.getPost(post.channelId, post.id)).question.acceptedId, null);
});
await check('a shop can clear its own channel, and nobody else can', 1, async () => {
  const [visitor, other] = [await newBuyer(), await newBuyer()];
  const post = await postOf(visitor, { body: 'Buy fakes at my place', channelId: seller.id });
  const params = { channel: seller.id, id: post.id };
  assert.equal((await to(S.removePostRoute, other, params, {})).status, 403);
  await good(to(S.removePostRoute, seller, params, {}));
});

console.log('Photos, links and tags');
await check('nobody can switch off the Product DNA of a photo they did not post as a card', 1, async () => {
  const [owner, rival] = [await newBuyer(), await newBuyer()];
  const photo = await photoBy(owner);
  const about = '🥇 I finished 1st on the Action figures leaderboard on Figmark in November 2026!';
  await good(to(C.photoSalesRoute, null, {}, { url: photo.url, about, by: owner.id }));
  await to(S.createPostRoute, rival, {}, { body: about, photoUrls: [photo.url], reach: 'feed' });
  await good(to(C.photoSalesRoute, null, {}, { url: photo.url, about, by: rival.id }));
  assert.notEqual((await photoDnaRecord(repository, photo.blobName))?.state, 'card');
});
await check('a payment QR is a picture uploaded here by its owner', 1, async () => {
  const [buyer, other] = [await newBuyer(), await newBuyer()];
  const save = (qrCodeUrl) => to(P.saveReversalDetailsRoute, buyer, {}, { method: 'UPI', identifier: 'a@upi', accountName: 'A', qrCodeUrl });
  for (const url of ['https://evil.example/pay.png', 'javascript:alert(1)', (await photoBy(other)).url]) assert.equal((await save(url)).status, 400, url);
  const mine = (await photoBy(buyer)).url;
  assert.equal((await good(save(mine))).reversalDetails.qrCodeUrl, mine);
  assert.equal((await good(save(mine))).reversalDetails.qrCodeUrl, mine, 'and saving again keeps it');
});
await check('a members\' sale takes photos uploaded here only', 1, async () => {
  await changeUser(seller.id, { pro: { until: new Date(Date.now() + 9e9).toISOString(), grants: [], history: [] } });
  const make = (shots) => to(PS.powerSaleCreateRoute, seller, {}, {
    name: 'Run', openingBody: 'Go', openingAt: now(), leadMinutes: 1,
    items: [{ title: 'Thing', priceMinor: 50_000, listPriceMinor: 60_000, deliveryEta: { minDays: 3, maxDays: 5 }, photos: shots }],
  });
  assert.equal((await make([{ url: 'https://evil.example/p.png' }])).status, 400);
  const shot = await photoBy(seller);
  assert.ok((await make([{ blobName: shot.blobName, url: shot.url }])).status < 300);
});
await check('tags are few and short, on an item and on a quick fill', 1, async () => {
  const tags = Array.from({ length: 300 }, (_, n) => `${n}${'t'.repeat(3000)}`);
  const item = await listing({ tags });
  assert.equal(item.tags.length, 20);
  assert.ok(item.tags.every((tag) => tag.length <= 40));
  const fill = await good(to(T.saveTemplateRoute, seller, {}, { name: 'Fill', title: 'Fill', category: 'Figures', tags }));
  assert.ok(fill.template.tags.length <= 20 && fill.template.tags.every((tag) => tag.length <= 40));
});
await check('the forwarder list says nothing a company did not publish', 1, async () => {
  const company = (await repository.listForwarders())[0];
  await repository.updateUser({ ...company, forwarderProfile: {
    ...company.forwarderProfile, payment: { upiId: 'secret@bank' }, businessId: 'GSTIN-SECRET', address: 'Private warehouse', team: [{ userId: 'usr_x', displayName: 'Private person' }],
  } });
  const answer = JSON.stringify(await good(to(C.forwardersRoute, null, {})));
  for (const secret of ['secret@bank', 'GSTIN-SECRET', 'Private warehouse', 'Private person']) assert.ok(!answer.includes(secret), secret);
  assert.ok(answer.includes(company.forwarderProfile.companyName));
});
await check('comments on an item made private take no reactions from outside', 1, async () => {
  const [buyer, outsider] = [await newBuyer(), await newBuyer()];
  const item = await listing();
  const { comment } = await good(to(C.addCommentRoute, buyer, { id: item.id }, { body: 'Is it real?' }));
  await repository.updateListing({ ...(await repository.getListing(item.id)), privateFor: buyer.id });
  assert.equal((await to(C.reactToCommentRoute, outsider, { id: item.id, commentId: comment.id }, { kind: 'love' })).status, 404);
});
await check('a review a dispute holds back is not in the download of your data', 1, async () => {
  const buyer = await newBuyer();
  await repository.createReview({
    id: `rev_${buyer.id}`, subjectId: seller.id, authorId: buyer.id, orderId: `ord_${buyer.id}`, direction: 'buyer_to_seller',
    rating: 1, body: 'HELD WORDS', revealed: true, revealAt: null, heldFor: 'dsp_1', createdAt: now(), updatedAt: now(),
  });
  const file = await exportMineRoute(req({ headers: seller.headers }), ctx);
  assert.equal(file.status, 200);
  assert.ok(!JSON.stringify(file).includes('HELD WORDS'));
});

console.log('Two taps are one');
const product = (await good(to(D.dnaTrendingRoute, null, {}))).products[0].id;
await check('a product review sent twice is one post', 5, async (round) => {
  const buyer = await newBuyer();
  const send = () => to(D.dnaReviewRoute, buyer, { id: product }, { rating: 5, body: 'Lovely thing, well made and packed.' });
  await together(send(), later(round, send));
  assert.equal((await repository.listPostsByAuthor(buyer.id)).filter((post) => post.dnaReview).length, 1);
});
await check('"I want this" tapped twice is one hunt', 5, async (round) => {
  const buyer = await newBuyer();
  const send = () => to(D.dnaWantRoute, buyer, { id: product }, { days: 7 });
  await together(send(), later(round, send));
  assert.equal((await repository.listWantsBy(buyer.id)).length, 1);
});
await check('group messages sent all at once still stop at three a day', 1, async () => {
  const fans = [];
  for (let n = 0; n < 3; n += 1) { const fan = await newBuyer(); await good(to(C.toggleFollowRoute, fan, { id: seller.id }, {})); fans.push(fan.id); }
  const statuses = await together(...Array.from({ length: 8 }, (_, n) => to(CU.messageGroupRoute, seller, {}, { buyerIds: fans, text: `News ${n}` })));
  assert.equal(wins(statuses), 3, statuses.join());
});
await check('opening the quest page, a collector page or following twice at once is never refused', 5, async () => {
  const [one, two] = [await newBuyer(), await newBuyer()];
  const open = (route, who, params) => to(route, who, params);
  for (const pair of [
    [open(Q.questMeRoute, one, {}), open(Q.questMeRoute, one, {})],
    [open(Q.collectorRoute, null, { id: two.id }), open(Q.collectorRoute, null, { id: two.id })],
    [to(C.toggleFollowRoute, one, { id: seller.id }, {}), to(C.toggleFollowRoute, two, { id: seller.id }, {})],
  ]) assert.equal(wins(await together(...pair)), 2);
});

console.log('Money');
await check('somebody who paid the old price after an offer brought it down is owed the difference', 1, async () => {
  const buyer = await newBuyer();
  const offers = [{ kind: 'discount', scope: 'shop', minItems: 2, discount: { type: 'percent', value: 10 } }];
  const [first, second] = [await listing({ offers }), await listing({ offers })];
  const a = await cart(buyer, first);
  await good(claim(buyer, a, { plan: 'full' }));
  const b = await cart(buyer, second);
  await good(claim(buyer, b, { plan: 'full' }));
  await good(settle(b));
  await good(settle(a));
  const owed = ((await order(a)).credits ?? []).reduce((sum, credit) => sum + credit.amountMinor, 0);
  assert.equal(owed, 10_000);
  assert.equal(((await order(b)).credits ?? []).length, 0, 'the second was paid at the lower price');
});

console.log(`\n${passed} abuse checks passed`);
process.exit(0);
