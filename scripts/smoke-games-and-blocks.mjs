/**
 * Games that always finish, and people kept apart.
 *
 * A shop that keeps the pick for itself has a week, with two reminders, before
 * the people who played decide; a post people have a prize riding on stays up
 * until it is settled; and somebody blocked, or suspended, reaches nobody
 * through a comment, a reaction, a suggestion or a want. Then the notices:
 * a price drop, a drop opening to everybody and a forwarder's booking are only
 * told when they are true, and always to whoever they concern.
 */
import assert from 'node:assert/strict';
import {
  C, call, cancel, changeOrder, changeUser, check, ctx, dist, fns, good, listing, newBuyer, now, paidOrder, passed, repository, req, seller,
} from './race-kit.mjs';

const load = (file) => import(new URL(file, fns));
const SO = await load('social-routes.js');
const PW = await load('power-sale.js');
const ST = await load('store-routes.js');
const AD = await load('admin-routes.js');
const FD = await load('feed-routes.js');
const PR = await load('pro-routes.js');
const LY = await load('loyalty-routes.js');
const WA = await load('want-routes.js');
const { reconcilePreOrder } = await load('preorder.js');
const { settleDueGames } = await import(new URL('api/src/play.js', dist));
const { saveCards } = await import(new URL('api/src/loyalty.js', dist));
const { forget } = await import(new URL('api/src/rate-limit.js', dist));

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const at = (days) => new Date(Date.now() + days * DAY).toISOString();
const to = (route, who, params, body, query = {}) => route({
  ...req({ headers: who?.headers ?? {}, params, body }), query: new URLSearchParams(query),
}, ctx);
const refused = async (answer, status) => assert.equal((await answer).status, status, JSON.stringify((await answer).jsonBody));
const news = async (who, words) => (await repository.listNotifications(who.id, 300))
  .filter((row) => words.test(`${row.title} ${row.body}`));
const post = async (who, body) => {
  await forget(who.id, 'post');
  return (await good(to(SO.createPostRoute, who, {}, body))).post;
};
const on = (made) => ({ channel: made.channelId, id: made.id });
const back = (made, change) => repository.mutatePost(made.channelId, made.id, change);
const saved = (made) => repository.getPost(made.channelId, made.id);
const settleOn = (days) => settleDueGames(repository, Date.now() + days * DAY);
const credits = async (who) => (await repository.getUserById(who.id)).storeCredits ?? [];

/** A competition whose entries closed this moment, with this many in it. */
const contest = async (judging, entrants) => {
  const made = await post(seller, { storeId: seller.id, body: 'Show us', contest: {
    title: `Shelf ${judging}`, rules: '', entriesHours: 2, votingHours: 2, judging, prizes: [{ amountMinor: 50_000 }],
  } });
  const people = [];
  for (let i = 0; i < entrants; i += 1) people.push(await newBuyer());
  await back(made, (current) => ({ ...current, createdAt: at(-1), contest: {
    ...current.contest, entriesCloseAt: new Date(Date.now() - 1000).toISOString(), endsAt: at(1),
    entries: people.map((person, i) => ({ id: `e${i}`, userId: person.id, name: `N${i}`, photoUrl: '/x.jpg', caption: '', at: at(-0.5) })),
  } }));
  return { made, people };
};

await check('a competition the shop never judges goes to everybody\'s vote after a week, with two warnings', 1, async () => {
  const { made, people } = await contest('store', 3);
  await settleOn(0);
  assert.equal((await news(seller, /within 7 days/)).length, 1);
  await settleOn(3.1);
  await settleOn(3.2);
  assert.equal((await news(seller, /People are waiting: pick the winners of Shelf store/)).length, 1, 'reminded once');
  await settleOn(6.1);
  assert.equal((await news(seller, /Last day to pick the winners of Shelf store/)).length, 1);
  await settleOn(6.9);
  assert.equal((await saved(made)).contest.judging, 'store', 'the shop has its whole week');
  await settleOn(7.2);
  const voting = await saved(made);
  assert.equal(voting.contest.judging, 'audience');
  assert.equal(voting.poll.options.length, 3);
  assert.ok(Date.parse(voting.contest.endsAt) >= Date.now() + 8 * DAY, 'the vote gets its full length');
  assert.equal((await news(people[0], /Voting is open: Shelf store/)).length, 1);
  await refused(to(SO.judgeRoute, seller, on(made), { action: 'winners', entryIds: ['e0'] }), 400);
  await back(made, (current) => ({ ...current, poll: { ...current.poll, options: current.poll.options.map((option) => (option.id === 'e1' ? { ...option, voterIds: ['usr_x'] } : option)) } }));
  await settleOn(9);
  const over = await saved(made);
  assert.ok(over.contest.settledAt);
  assert.equal(over.contest.winners[0].userId, people[1].id);
  assert.equal((await credits(people[1])).length, 1);
});
await check('one waiting since long ago is warned a day before it is taken over', 1, async () => {
  const { made } = await contest('store', 2);
  await back(made, (current) => ({ ...current, contest: { ...current.contest, title: 'Old shelf', entriesCloseAt: at(-40), endsAt: at(-30), judgeToldAt: at(-40) } }));
  await settleOn(0);
  assert.equal((await news(seller, /Last day to pick the winners of Old shelf/)).length, 1);
  await settleOn(0.5);
  assert.equal((await saved(made)).contest.judging, 'store');
  await settleOn(1.1);
  assert.equal((await saved(made)).contest.judging, 'audience');
});
await check('too few entries for a shortlist go straight to the vote, and nobody entering ends it', 1, async () => {
  const { made } = await contest('mixed', 1);
  await settleOn(0);
  assert.equal((await saved(made)).poll.options.length, 1);
  const { made: empty } = await contest('store', 0);
  await settleOn(0);
  assert.ok((await saved(empty)).contest.settledAt);
  assert.equal((await news(seller, /Shelf store ended without a winner/)).length, 1);
  await good(to(SO.removePostRoute, seller, on(empty)));
});
await check('the closest guess is paid when the shop never picks', 1, async () => {
  const made = await post(seller, { storeId: seller.id, body: 'Guess it', guess: { answerMinor: 100_000, revealInHours: 1, prize: { amountMinor: 20_000, judge: 'store' } } });
  const near = await newBuyer();
  const far = await newBuyer();
  await good(to(SO.guessPriceRoute, near, on(made), { amountMinor: 99_000 }));
  await good(to(SO.guessPriceRoute, far, on(made), { amountMinor: 50_000 }));
  await back(made, (current) => ({ ...current, guess: { ...current.guess, revealAt: new Date(Date.now() - 1000).toISOString() } }));
  await settleOn(0);
  await refused(to(SO.removePostRoute, seller, on(made)), 409);
  await settleOn(6.1);
  await settleOn(7.2);
  await settleOn(8);
  assert.equal((await saved(made)).guess.winners[0].userId, near.id);
  assert.equal((await credits(near)).length, 1);
  assert.equal((await credits(far)).length, 0);
  await good(to(SO.removePostRoute, seller, on(made)));
});
await check('the most-liked argument is paid when the shop never picks, and one with none is closed', 1, async () => {
  const debate = async () => {
    const made = await post(seller, { storeId: seller.id, body: 'Which one', photoUrls: ['/api/photos/a.jpg', '/api/photos/b.jpg'], poll: { options: ['A', 'B'], closesInHours: 24 }, debate: { prize: { amountMinor: 20_000, judge: 'store' } } });
    assert.equal((await saved(made)).debate?.prize?.judge, 'store', 'the debate carries the prize');
    return made;
  };
  const made = await debate();
  const writer = await newBuyer();
  const fan = await newBuyer();
  await good(to(SO.voteRoute, writer, on(made), { optionId: 'opt_1' }));
  const { comment } = await good(to(SO.addPostCommentRoute, writer, on(made), { body: 'A, for the paint alone.' }));
  const id = comment?.id ?? (await saved(made)).comments[0].id;
  await good(to(SO.likeCommentRoute, fan, { ...on(made), comment: id }, {}));
  const quiet = await debate();
  for (const each of [made, quiet]) await back(each, (current) => ({ ...current, poll: { ...current.poll, closesAt: new Date(Date.now() - 1000).toISOString() } }));
  await settleOn(0);
  await settleOn(0.1);
  assert.ok(!(await repository.listOpenGames(now(), 1000)).some((row) => row.id === quiet.id), 'nobody argued: over');
  await refused(to(SO.removePostRoute, seller, on(made)), 409);
  await settleOn(6.1);
  await settleOn(7.2);
  assert.equal((await saved(made)).debate.best.userId, writer.id);
  assert.equal((await credits(writer)).length, 1);
});
await check('a game people joined cannot be deleted before its prize is settled', 1, async () => {
  const { made } = await contest('store', 2);
  await refused(to(SO.removePostRoute, seller, on(made)), 409);
  const poll = await post(seller, { storeId: seller.id, body: 'Which', poll: { options: ['a', 'b'], closesInHours: 24, reward: { amountMinor: 10_000, maxVoters: 2 } } });
  await good(to(SO.voteRoute, await newBuyer(), on(poll), { optionId: 'opt_1' }));
  await refused(to(SO.removePostRoute, seller, on(poll)), 409);
  const untouched = await post(seller, { storeId: seller.id, body: 'Nobody yet', poll: { options: ['a', 'b'], closesInHours: 24, reward: { amountMinor: 10_000, maxVoters: 2 } } });
  await good(to(SO.removePostRoute, seller, on(untouched)));
});

await check('somebody blocked cannot comment, react, repost or like, either way round', 1, async () => {
  const [writer, other, third] = [await newBuyer(), await newBuyer(), await newBuyer()];
  const made = await post(writer, { body: 'My shelf' });
  await good(to(SO.reactRoute, other, on(made), { kind: 'love' }));
  await good(to(SO.addPostCommentRoute, writer, on(made), { body: 'More soon.' }));
  await good(to(SO.addPostCommentRoute, third, on(made), { body: 'Lovely.' }));
  const comments = (await saved(made)).comments;
  await changeUser(writer.id, { messageBlocks: [other.id] });
  await refused(to(SO.addPostCommentRoute, other, on(made), { body: 'Rude' }), 403);
  await refused(to(SO.reactRoute, other, on(made), { kind: 'wow' }), 403);
  await refused(to(SO.sharePostRoute, other, on(made), { mode: 'repost' }), 403);
  await refused(to(SO.likeCommentRoute, other, { ...on(made), comment: comments[0].id }, {}), 403);
  await good(to(SO.reactRoute, other, on(made), { kind: null }));
  await good(to(SO.likeCommentRoute, other, { ...on(made), comment: comments[1].id }, {}));
  const theirs = await post(other, { body: 'Mine' });
  await refused(to(SO.addPostCommentRoute, writer, on(theirs), { body: 'Hello' }), 403);
  await good(to(SO.addPostCommentRoute, third, on(theirs), { body: 'Hello' }));
});
await check('nothing can be written on a suspended account\'s post, and neither it nor anybody blocked is suggested', 1, async () => {
  const [viewer, blocked, gone, fine] = [await newBuyer(), await newBuyer(), await newBuyer(), await newBuyer()];
  const posts = [];
  for (const who of [blocked, gone, fine]) {
    const made = await post(who, { body: `Hello from ${who.id}` });
    await good(to(SO.reactRoute, viewer, on(made), { kind: 'love' }));
    posts.push(made);
  }
  const shown = async () => (await good(to(FD.suggestionsRoute, viewer, {}, undefined, { only: 'people' }))).suggestions.map((row) => row.id);
  assert.ok((await shown()).includes(blocked.id) && (await shown()).includes(gone.id));
  await changeUser(blocked.id, { messageBlocks: [viewer.id] });
  await good(to(AD.adminSuspendRoute, seller, { id: gone.id }, { suspended: true }));
  const ids = await shown();
  assert.ok(!ids.includes(blocked.id) && !ids.includes(gone.id));
  assert.ok(ids.includes(fine.id));
  await refused(to(SO.addPostCommentRoute, viewer, on(posts[1]), { body: 'Still here?' }), 404);
});
await check('a want hides a suspended shop\'s answer, and is gone while its buyer is suspended', 1, async () => {
  const buyer = await newBuyer();
  const shop = await newBuyer();
  const { sellerProfile } = await repository.getUserById(seller.id);
  await changeUser(shop.id, { capabilities: ['buy', 'sell'], sellerProfile: { ...sellerProfile, storefrontName: 'Answers', username: 'answersshop', handle: 'answersshop', managers: [] } });
  const { want } = await good(to(WA.wantPostRoute, buyer, {}, { title: 'Rare Zorg figure', category: 'Figures' }));
  await good(to(WA.wantOfferRoute, shop, { id: want.id }, { message: 'I have one here', storeId: shop.id }, { buyer: buyer.id }));
  assert.equal((await news(buyer, /answered a want/)).length, 1);
  assert.equal((await news(shop, /answered a want/)).length, 0);
  const read = () => to(WA.wantReadRoute, null, { id: want.id }, undefined, { buyer: buyer.id });
  assert.equal((await good(read())).offers.length, 1);
  await good(to(AD.adminSuspendRoute, seller, { id: shop.id }, { suspended: true }));
  assert.equal((await good(read())).offers.length, 0);
  await good(to(AD.adminSuspendRoute, seller, { id: buyer.id }, { suspended: true }));
  await refused(read(), 404);
});

await check('a price drop is only news while the item can be bought, and not to somebody banned', 1, async () => {
  const drop = async (change) => {
    const item = await listing({ priceMinor: 100_000 });
    const [saver, banned] = [await newBuyer(), await newBuyer()];
    for (const who of [saver, banned]) await good(to(C.toggleLikeRoute, who, { id: item.id }, { like: true }));
    const shop = await repository.getUserById(seller.id);
    await changeUser(seller.id, { shopBans: [{ userId: banned.id, scopes: ['buy'], at: now() }] });
    await repository.updateListing({ ...(await repository.getListing(item.id)), ...change });
    await good(to(C.editListingRoute, seller, { id: item.id }, { priceMinor: 60_000 }));
    await changeUser(seller.id, { shopBans: shop.shopBans ?? [] });
    return [(await news(saver, /Race item/)).length, (await news(banned, /Race item/)).length];
  };
  assert.deepEqual(await drop({}), [1, 0]);
  assert.deepEqual(await drop({ status: 'sold_out', quantityAvailable: 0 }), [0, 0]);
  assert.deepEqual(await drop({ expiresAt: at(-2) }), [0, 0]);
  assert.deepEqual(await drop({ unlisted: true }), [0, 0]);
});
await check('"open to everyone" is only said of an item still there', 1, async () => {
  const run = async (id, change, early) => {
    const minutes = (m) => new Date(Date.now() + m * 60_000);
    const sale = async () => (await repository.listPowerSales(seller.id)).find((row) => row.id === id);
    await (repository.createPowerSale ?? repository.savePowerSale).call(repository, {
      id, sellerId: seller.id, name: id, status: 'scheduled', openingAt: minutes(-30).toISOString(), openingBody: 'On', closingBody: 'Bye',
      leadMinutes: 0, everyMinutes: 1, windowMinutes: 5, afterWindow: { feed: true, channel: false },
      items: [{ title: `Piece ${id}`, description: '', category: 'Figures', condition: 'new', priceMinor: 1000, listPriceMinor: 2000, quantity: 1 }],
      reminders: [], createdAt: now(), updatedAt: now(),
    });
    await PW.advancePowerSale(repository, await sale(), { now: minutes(-29) });
    if (early) await PW.advancePowerSale(repository, await sale(), { now: minutes(-26) });
    await repository.updateListing({ ...(await repository.getListing((await sale()).items[0].listingId)), ...change });
    await PW.advancePowerSale(repository, await sale(), { now: minutes(0) });
    return (await repository.listPosts(seller.id, 50)).some((row) => row.body?.includes(`Now open to everyone: Piece ${id}`));
  };
  assert.equal(await run('ps_stays', {}), true);
  assert.equal(await run('ps_sold', { status: 'sold_out', quantityAvailable: 0 }), false);
  assert.equal(await run('ps_taken', { status: 'archived' }, true), false);
});
await check('a forwarder is told when it loses a lot, and a finished lot keeps its forwarder', 1, async () => {
  const pattern = (await repository.listForwarders()).find((user) => user.forwarderProfile);
  const carrier = async (companyName) => {
    const who = await newBuyer();
    await changeUser(who.id, { forwarderProfile: { ...pattern.forwarderProfile, companyName, team: [], autoAccept: true } });
    return who;
  };
  const [first, second] = [await carrier('First Freight'), await carrier('Second Freight')];
  const lots = await repository.listLots({ sellerId: seller.id });
  const lot = lots.find((row) => row.status !== 'closed');
  const book = (id, storeOwnerId) => to(ST.bookForwarderRoute, seller, { id }, { storeOwnerId });
  await good(book(lot.id, first.id));
  await good(book(lot.id, second.id));
  assert.equal((await news(first, /booked you on/)).length, 1);
  assert.equal((await news(first, /took you off/)).length, 1);
  await good(book(lot.id, null));
  assert.equal((await news(second, /took you off/)).length, 1);
  const done = lots.find((row) => row.status === 'closed');
  await refused(book(done.id, first.id), 409);
  assert.equal((await news(first, /booked you on/)).length, 1);
});
await check('a pre-order emptied after bookings closed is over', 1, async () => {
  const item = await listing({ preOrder: { fillThreshold: 2, cutoffAt: at(20) }, quantityAvailable: 50 });
  const ids = [await paidOrder(await newBuyer(), item), await paidOrder(await newBuyer(), item)];
  const read = () => repository.getListing(item.id);
  const { preOrder } = await read();
  await repository.updateListing({ ...(await read()), preOrder: { ...preOrder, cutoffAt: at(-0.001) } });
  await reconcilePreOrder(repository, await read());
  assert.ok((await read()).preOrder.filledAt);
  for (const id of ids) await good(cancel(id));
  await reconcilePreOrder(repository, await read());
  assert.ok((await read()).preOrder.closedAt);
  assert.equal((await news(seller, /nobody is left in it/)).length, 1);
});
await check('costs saved in bulk need Pro, like costs saved one by one', 1, async () => {
  const id = await paidOrder(await newBuyer(), await listing());
  const { pro } = await repository.getUserById(seller.id);
  const save = () => to(PR.saveOrderCostsBatchRoute, seller, {}, { changes: [{ orderId: id, book: { unitPriceMinor: 500 } }] });
  await changeUser(seller.id, { pro: null });
  await refused(save(), 402);
  await changeUser(seller.id, { pro: { plan: 'monthly', startedAt: at(-1), until: at(90), expiresAt: at(90) } });
  await good(save());
  await changeUser(seller.id, { pro });
});
await check('a reward already earned is still in the wallet after the shop deletes its card', 1, async () => {
  const { pro } = await repository.getUserById(seller.id);
  await changeUser(seller.id, { pro: { plan: 'monthly', startedAt: at(-1), until: at(90), expiresAt: at(90) } });
  const card = {
    id: 'lc_ends', ownerId: seller.id, name: 'Ends', theme: 'gold', active: true, listingIds: null, minOrderMinor: 0,
    rewards: Array.from({ length: 8 }, (_, i) => (i === 0 ? { kind: 'free_item', text: 'A keychain', note: 'A keychain' } : null)), createdAt: at(-30), updatedAt: at(-30),
  };
  await saveCards(repository, seller.id, () => [card]);
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, await listing());
  await changeOrder(id, { status: 'delivered', completedAt: now() });
  const mine = async () => (await good(call(LY.myLoyaltyRoute, buyer))).cards.filter((row) => row.card.id === card.id);
  assert.equal((await mine())[0].rewards[0].status, 'ready');
  await good(to(LY.deleteCardRoute, seller, { id: card.id }, {}));
  const [kept] = await mine();
  assert.equal(kept.ended, true);
  assert.equal(kept.rewards[0].status, 'ready');
  await changeUser(seller.id, { pro });
});

console.log(`\n${passed} checks passed.`);
process.exit(0);
