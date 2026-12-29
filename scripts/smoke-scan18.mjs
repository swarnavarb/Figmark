/**
 * Smoke test for the eighteenth scan's fixes: prizes owed until they are
 * paid, who may win one, a fee booked however the release goes, reports about
 * one thing in a lot, clocks that carry on past one bad order, reviews by
 * whoever sells the product, stars that follow the reviews, and notices sent
 * once. Run `npm run build:api && npm run build:fixtures` first.
 */
import assert from 'node:assert/strict';
import {
  C, StaleWriteError, call, cart, changeOrder, changeUser, check, claim, ctx, delivered, dist, fns, good, listing, newBuyer, order, paidOrder, repository, req, seller, storesOwn,
} from './race-kit.mjs';

const at = (file) => import(new URL(file, fns));
const api = (file) => import(new URL(`api/src/${file}`, dist));
const [SO, D, IN, { forgetCatalogue }] = await Promise.all([
  at('social-routes.js'), at('dna-routes.js'), at('insight-routes.js'), at('catalog-routes.js'),
]);
const [PL, DL, B, CM, OPS, M] = await Promise.all([
  api('play.js'), api('delivery.js'), api('billing.js'), api('community.js'), api('ops-inbox.js'), api('moderation.js'),
]);
const to = (route, who, params, body, query = {}) => route({ ...req({ headers: who?.headers ?? {}, params, body }), query: new URLSearchParams(query) }, ctx);
const ok = async (answer) => {
  const { status, jsonBody } = await answer;
  assert.ok(status < 300, `${status} ${JSON.stringify(jsonBody)}`);
  return jsonBody;
};
const refused = async (answer, status, code) => {
  const got = await answer;
  assert.equal(got.status, status, JSON.stringify(got.jsonBody));
  assert.equal(got.jsonBody.error, code);
};
const DAY = 86_400_000;
const day = (n) => new Date(Date.now() + n * DAY).toISOString();
const later = (minutes) => Date.now() + minutes * 60_000;
const credits = async (who) => ((await repository.getUserById(who.id)).storeCredits ?? []).map((credit) => credit.amountMinor);
const notices = async (who, title) => (await repository.listNotifications(who.id, 200)).filter((row) => title.test(row.title));
const postOf = (made) => repository.getPost(made.channelId, made.id);
const busy = () => Object.assign(new Error('Request rate is large'), { code: 429 });
/** `work` with one of the store's methods replaced for as long as it takes. */
const swapped = async (name, make, work) => {
  const real = Object.getOwnPropertyDescriptor(repository, name);
  const before = real ? storesOwn(name) : repository[name];
  repository[name] = make((...args) => before.apply(repository, args));
  try {
    return await work();
  } finally {
    if (real) Object.defineProperty(repository, name, real);
    else delete repository[name];
  }
};
const asCrew = async (who, work) => {
  const { sellerProfile } = await repository.getUserById(seller.id);
  await changeUser(seller.id, { sellerProfile: { ...sellerProfile, managers: [...(sellerProfile.managers ?? []), { userId: who.id, permissions: ['posts'], addedAt: day(0) }] } });
  try {
    return await work();
  } finally {
    await changeUser(seller.id, { sellerProfile });
  }
};

/** A shop's competition whose vote just closed, with so many votes on each entry. */
const contest = async (votes, judging = 'audience') => {
  const { post } = await ok(to(SO.createPostRoute, seller, {}, {
    storeId: seller.id, body: 'Show us your shelf',
    contest: { title: 'Shelves', rules: '', entriesHours: 2, votingHours: 2, judging, prizes: [{ amountMinor: 50_000 }, { amountMinor: 20_000 }] },
  }));
  const people = [];
  for (const _ of votes) people.push(await newBuyer());
  await repository.mutatePost(post.channelId, post.id, (current) => ({
    ...current, createdAt: day(-2),
    contest: {
      ...current.contest, entriesCloseAt: day(-1), votingToldAt: day(-1), endsAt: judging === 'store' ? current.contest.endsAt : day(-0.01),
      entries: people.map((who, i) => ({ id: `e${i}`, userId: who.id, name: `N${i}`, photoUrl: '/x.jpg', caption: '', at: day(-1.5) })),
    },
    ...(current.poll ? {
      poll: {
        ...current.poll, closesAt: day(-0.01),
        options: people.map((_, i) => ({ id: `e${i}`, label: `N${i}`, voterIds: Array.from({ length: votes[i] }, (__, k) => `usr_v${k}`) })),
      },
    } : {}),
  }));
  return { post, people };
};
const drive = async (sharers, joins, more = {}) => {
  const { post } = await ok(to(SO.createPostRoute, seller, {}, {
    storeId: seller.id, body: 'Bring your friends', referral: { rewardMinor: 10_000, maxPerPerson: 5, topPrizeMinor: 30_000, hours: 24, ...more },
  }));
  await repository.mutatePost(post.channelId, post.id, (current) => ({
    ...current,
    referral: {
      ...current.referral, endsAt: day(-0.01), sharers: sharers.map((who) => ({ userId: who.id, name: 'S', at: day(-1) })),
      joins: joins.map(([who, by]) => ({ userId: who.id, sharerId: by.id, at: day(-0.5) })),
    },
  }));
  return post;
};
/** Every write to these people's accounts refused while `work` runs. */
const unsaved = (people, work) => swapped('updateUser', (real) => async (user, ...rest) => {
  if (people.some((who) => who.id === user.id)) throw busy();
  return real(user, ...rest);
}, work);

/* ── 1. A prize is owed until it is paid ────────────────────────────────── */

await check('a prize that could not be saved is not announced, and is paid by the clock', 1, async () => {
  const { post, people: [first, second] } = await contest([5, 2]);
  await unsaved([first], () => PL.settleDueGames(repository));
  assert.deepEqual(await credits(first), []);
  assert.equal((await notices(first, /You placed/)).length, 0, 'told only once it is theirs');
  assert.deepEqual(await credits(second), [20_000], 'nobody else waits for it');
  assert.ok((await postOf(post)).payoutsDue.contest);
  assert.equal(PL.prizeUnsettled(await postOf(post)), true, 'the post cannot go while it owes somebody');
  await PL.settleDueGames(repository, later(10));
  assert.deepEqual(await credits(first), [50_000]);
  assert.equal((await notices(first, /You placed/)).length, 1);
  assert.equal((await notices(second, /You placed/)).length, 1, 'told once');
  assert.equal('payoutsDue' in (await postOf(post)), false);
  await PL.settleDueGames(repository, later(60));
  assert.deepEqual([await credits(first), await credits(second)], [[50_000], [20_000]]);
});

await check('a server that stops between the result and the prizes loses nobody theirs', 1, async () => {
  const { post, people: [first, second] } = await contest([5, 2]);
  await swapped('mutatePost', (real) => async (...args) => {
    const saved = await real(...args);
    if (saved?.contest?.settledAt) throw new Error('host stopped');
    return saved;
  }, () => PL.settleDueGames(repository));
  assert.equal((await postOf(post)).contest.winners.length, 2);
  assert.deepEqual(await credits(first), []);
  // Several clocks at once: one of them takes it up.
  await Promise.all([10, 10, 10].map((minutes) => PL.settleDueGames(repository, later(minutes))));
  assert.deepEqual([await credits(first), await credits(second)], [[50_000], [20_000]]);
  assert.equal((await notices(first, /You placed/)).length, 1);
});

await check('a poll pays the voters it settled on, however many tries it takes', 1, async () => {
  const { post } = await ok(to(SO.createPostRoute, seller, {}, {
    storeId: seller.id, body: 'Which next?', poll: { options: ['A', 'B'], closesInHours: 24, reward: { amountMinor: 5_000, maxVoters: 2 } },
  }));
  const voters = [await newBuyer(), await newBuyer(), await newBuyer()];
  await repository.mutatePost(post.channelId, post.id, (current) => ({
    ...current, poll: { ...current.poll, closesAt: day(-0.01), options: current.poll.options.map((option, i) => ({ ...option, voterIds: i ? [] : voters.map((who) => who.id) })) },
  }));
  await unsaved([voters[1]], () => PL.settleDueGames(repository));
  assert.deepEqual(await Promise.all(voters.map(credits)), [[5_000], [], []]);
  await PL.settleDueGames(repository, later(10));
  assert.deepEqual(await Promise.all(voters.map(credits)), [[5_000], [5_000], []]);
  assert.equal((await notices(voters[0], /Your pick won/)).length, 1);
  assert.equal((await notices(voters[1], /Your pick won/)).length, 1);
});

await check('"Spread the word" credit and welcome credit are paid in the end too', 1, async () => {
  const [sharer, friend] = [await newBuyer(), await newBuyer()];
  const post = await drive([sharer], [[friend, sharer]], { welcomeMinor: 7_000 });
  await unsaved([sharer, friend], () => PL.settleDueGames(repository));
  assert.deepEqual([await credits(sharer), await credits(friend)], [[], []]);
  await PL.settleDueGames(repository, later(10));
  assert.deepEqual([await credits(sharer), await credits(friend)], [[40_000], [7_000]]);
  await PL.settleDueGames(repository, later(20));
  assert.deepEqual([await credits(sharer), await credits(friend)], [[40_000], [7_000]]);
  assert.equal('payoutsDue' in (await postOf(post)), false);
});

/* ── 2. Who may win ─────────────────────────────────────────────────────── */

await check('a suspended entrant, or one on the shop\'s crew by now, does not win', 1, async () => {
  const one = await contest([5, 3, 2]);
  await changeUser(one.people[0].id, { suspended: true });
  await asCrew(one.people[1], () => PL.settleDueGames(repository));
  assert.deepEqual(await Promise.all(one.people.map(credits)), [[], [], [50_000]], 'the next one places');
  const none = await contest([4]);
  await changeUser(none.people[0].id, { suspended: true });
  await PL.settleDueGames(repository);
  const [told] = await notices(seller, /Shelves ended without a winner/);
  assert.ok(told && !/Nobody voted/.test(told.body), told?.body);
});

await check('a shop cannot pick one of them either', 1, async () => {
  const { post, people } = await contest([0, 0], 'store');
  await repository.mutatePost(post.channelId, post.id, (current) => ({ ...current, contest: { ...current.contest, endsAt: day(1) } }));
  await changeUser(people[0].id, { suspended: true });
  const pick = (entry) => to(SO.judgeRoute, seller, { channel: post.channelId, id: post.id }, { action: 'winners', entryIds: [entry] });
  await refused(pick('e0'), 400, 'invalid_winner');
  await ok(pick('e1'));
  assert.deepEqual(await credits(people[1]), [50_000]);
});

await check('a suspended sharer is not paid, and the next one leads', 1, async () => {
  const [bad, fair, a, b, c] = [await newBuyer(), await newBuyer(), await newBuyer(), await newBuyer(), await newBuyer()];
  await changeUser(bad.id, { suspended: true });
  await drive([bad, fair], [[a, bad], [b, bad], [c, fair]]);
  await PL.settleDueGames(repository);
  assert.deepEqual([await credits(bad), await credits(fair)], [[], [40_000]]);
});

/* ── 3. Figmark's fee on a released payment ─────────────────────────────── */

const onItsWay = async (more = {}) => {
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, await listing());
  await changeOrder(id, { status: 'shipped', checkpoints: { dispatched: day(-4) }, ...more });
  return { buyer, id };
};
const booked = async (id) => (await CM.loadLedger(repository)).filter((entry) => entry.reference === id);

await check('a fee whose ledger entry could not be written is written later, once', 1, async () => {
  const { buyer, id } = await onItsWay();
  const held = await order(id);
  await changeOrder(id, { paymentMethod: 'protected', hold: { ...held.hold, state: 'held', autoReleaseAt: day(3) } });
  const fee = B.orderFeeLine(await order(id)).totalMinor;
  assert.ok(fee > 0);
  await swapped('mutateSiteContent', (real) => async (doc, ...rest) => {
    if (/ledger/i.test(doc)) throw busy();
    return real(doc, ...rest);
  }, async () => DL.confirmReceived(await order(id), buyer.id, repository));
  assert.equal((await order(id)).hold.state, 'released');
  assert.equal((await booked(id)).length, 0);
  assert.equal((await repository.listOrdersOwingReleaseFee()).length, 1);
  await Promise.all([B.sweepReleaseFees(repository), B.sweepReleaseFees(repository)]);
  await B.sweepReleaseFees(repository);
  assert.deepEqual((await booked(id)).map((entry) => entry.amountMinor), [fee]);
  assert.equal((await repository.listOrdersOwingReleaseFee()).length, 0);
});

/* ── 4, 6, 7. Products ──────────────────────────────────────────────────── */

const list = async (who, title, more = {}) => {
  const made = (await good(call(C.createListingRoute, who, null, {
    title, priceMinor: 100_000, quantityAvailable: 1, sourcing: 'in_hand', category: 'Figures', deliveryEta: { minDays: 2, maxDays: 5 },
  }))).listing;
  const saved = Object.keys(more).length ? await repository.updateListing({ ...await repository.getListing(made.id), ...more }) : made;
  forgetCatalogue();
  return saved;
};
const productOf = (item) => ok(to(D.dnaOfListingRoute, null, { id: item.id }));
const newShop = async () => {
  const shop = await newBuyer();
  const { sellerProfile } = await repository.getUserById(seller.id);
  await changeUser(shop.id, { role: 'seller', sellerProfile: { ...sellerProfile, handle: `shop${shop.id.slice(-6)}`, storefrontName: 'Other shop', managers: [] } });
  return shop;
};
const review = (who, id, rating) => to(D.dnaReviewRoute, who, { id }, { rating, body: 'A good honest look at this one.' });
const starsOf = async (item, id) => {
  forgetCatalogue();
  const page = (await ok(to(D.dnaViewRoute, null, { id }))).rating;
  const card = (await productOf(item)).dna;
  assert.deepEqual([card.rating ?? null, card.ratings ?? 0], [page.average, page.count], 'the card says what the page says');
  return [page.average, page.count];
};

await check('one thing in a lot is moved off the wrong product, and the report about it is kept', 1, async () => {
  const other = await newShop();
  await productOf(await list(other, 'Kotobukiya Zoid Liger Zero'));
  const piece = (id, title, priceMinor) => ({ id, title, priceMinor, boxes: [[0.1, 0.1, 0.3, 0.3]] });
  const lot = await list(seller, 'Two kits together', { pieces: [piece('pc_a', 'Kotobukiya Zoid Liger Zero', 80_000), piece('pc_b', 'Tamiya Hornet buggy kit', 50_000)] });
  const before = (await productOf(lot)).items.find((item) => item.piece === 'pc_a').dna.id;
  await ok(to(D.dnaFixRoute, seller, {}, { kind: 'listing', id: lot.id, partition: seller.id, action: 'new', piece: 'pc_a' }));
  forgetCatalogue();
  assert.notEqual((await productOf(lot)).items.find((item) => item.piece === 'pc_a').dna.id, before);
  const reports = await repository.listSiteContentRange('dnarep:', 'dnarep;');
  assert.ok(reports.some((row) => row.id.includes(lot.id) && row.data.piece === 'pc_a'), JSON.stringify(reports.map((row) => row.id)));
});

await check('whoever sells a product cannot review it; what they wrote before does not count', 1, async () => {
  const [shop, helper, buyer] = [await newShop(), await newBuyer(), await newBuyer()];
  const item = await list(shop, 'Megahouse Sakura Haruno Gals');
  const { id } = (await productOf(item)).dna;
  await refused(review(shop, id, 5), 403, 'own_product');
  const { sellerProfile } = await repository.getUserById(shop.id);
  await changeUser(shop.id, { sellerProfile: { ...sellerProfile, managers: [{ userId: helper.id, permissions: ['posts'], addedAt: day(0) }] } });
  await refused(review(helper, id, 5), 403, 'own_product');
  assert.equal((await ok(to(D.dnaViewRoute, shop, { id }))).youSell, true);
  assert.equal((await ok(to(D.dnaViewRoute, buyer, { id }))).youSell, false);
  await ok(review(buyer, id, 3));
  // Somebody who reviewed it first and sells one now: shown as that, left out of the stars.
  const late = await newShop();
  await ok(review(late, id, 5));
  assert.deepEqual(await starsOf(item, id), [4, 2]);
  const theirs = await list(late, 'Megahouse Sakura Haruno Gals');
  assert.equal((await productOf(theirs)).dna.id, id);
  const view = await ok(to(D.dnaViewRoute, null, { id }));
  assert.equal(view.reviews.filter((row) => row.sells).length, 1);
  assert.deepEqual(await starsOf(item, id), [3, 1]);
});

await check('a review taken down leaves the stars on the card, and comes back with it', 1, async () => {
  const [shop, spam, fair] = [await newShop(), await newBuyer(), await newBuyer()];
  const item = await list(shop, 'Bandai Tamashii Goku Black Rose');
  const { id } = (await productOf(item)).dna;
  await ok(review(spam, id, 1));
  await ok(review(fair, id, 5));
  assert.deepEqual(await starsOf(item, id), [3, 2]);
  const bad = (await repository.listStoreReviews(`dna:${id}`)).find((row) => row.authorId === spam.id);
  const report = {
    id: 'rpt_scan18', kind: 'report', targetType: 'store_review', targetId: bad.id, parentId: `dna:${id}`, authorId: spam.id, excerpt: '',
    reporterId: 'x', reporterName: 'x', reason: 'spam', status: 'removed', createdAt: day(0), resolvedAt: day(0), resolvedBy: 'op', resolutionNote: null,
  };
  const card = async () => { const { dna } = await productOf(item); return [dna.rating, dna.ratings]; };
  await M.changeReports(repository, 'op', (reports) => [...reports, report]);
  assert.deepEqual(await card(), [5, 1], 'before anybody opens its page');
  await M.changeReports(repository, 'op', (reports) => reports.map((row) => (row.id === report.id ? { ...row, status: 'dismissed' } : row)));
  assert.deepEqual(await card(), [3, 2]);
});

/* ── 5. One order in the way ────────────────────────────────────────────── */

await check('one order changed at that moment does not stop the other reminders', 1, async () => {
  const sent = [];
  for (let n = 0; n < 4; n += 1) sent.push(await onItsWay());
  const [stuck] = (await repository.listOrdersAwaitingBuyerWord()).filter((row) => sent.some(({ id }) => id === row.id));
  await swapped('updateOrder', (real) => async (doc, ...rest) => {
    if (doc.id === stuck.id && doc.closeRemindedAt) throw new StaleWriteError('changed meanwhile');
    return real(doc, ...rest);
  }, () => DL.sendClosingReminders(repository));
  for (const { buyer } of sent) assert.equal((await notices(buyer, /closes in/)).length, 1);
});

/* ── 8. What is still owed ──────────────────────────────────────────────── */

await check('"oldest landed" is the oldest one, and an order written off waits on nobody', 1, async () => {
  const [cheap, dear] = [await listing({ priceMinor: 10_000 }), await listing({ priceMinor: 900_000 })];
  const landed = async (item, change) => {
    const buyer = await newBuyer();
    const id = await cart(buyer, item);
    await claim(buyer, id);
    await changeOrder(id, { paymentStatus: 'unpaid', accepted: true, status: 'confirmed', payments: [], ...change });
    return buyer;
  };
  await landed(cheap, { checkpoints: { india_received: day(-40) } });
  await landed(dear, { checkpoints: { india_received: day(-2) } });
  const gone = await landed(cheap, {
    status: 'delivered', checkpoints: { india_received: day(-90), delivered: day(-60) }, closure: { reason: 'written off', at: day(-50), owedMinor: 10_000 },
  });
  const { headline, pending } = await ok(to(IN.insightsRoute, seller, {}));
  assert.equal(headline.oldestWaitingDays, 40);
  assert.ok(pending.every((row) => row.totalMinor > 0 && row.who.id !== gone.id), JSON.stringify(pending));
});

/* ── 9, 10. Notices ─────────────────────────────────────────────────────── */

await check('a late dispute opened by several people at once changes hands and is told once', 3, async (round) => {
  const managers = [];
  for (let n = 0; n < 4; n += 1) {
    managers.push(await newBuyer());
    await changeUser(managers[n].id, { managerRights: { grantedAt: day(-90 + n), grantedBy: 'x', available: true } });
  }
  const buyer = await newBuyer();
  const id = `dsp_scan18_${round}`;
  await repository.createDispute({
    id, orderId: await delivered(buyer), raisedBy: buyer.id, raisedSide: 'buyer', againstUserId: seller.id, reason: 'Arrived broken', status: 'in_discussion',
    messages: [], evidence: [], createdAt: day(-20), updatedAt: day(-20), respondByAt: null, version: 0, managerIds: [managers[0].id],
    rounds: [{
      n: 1, managerId: managers[0].id, managerName: 'Zed', assignedAt: day(-19), assignedBy: 'system', decideBy: day(-9), payment: null, escalatedBy: null,
      decision: null, reassigned: [], adminNotifiedAt: day(-8),
    }],
  });
  await Promise.all([1, 2, 3].map(async () => CM.bringUpToDate(repository, structuredClone(await repository.getDisputeById(id)))));
  assert.equal((await repository.getDisputeById(id)).rounds[0].reassigned.length, 1);
  assert.equal((await notices(buyer, /community manager on your dispute/)).length, 1);
  const { managerId } = (await repository.getDisputeById(id)).rounds[0];
  assert.equal((await repository.listNotifications(managerId, 50)).filter((row) => row.link === `/dispute/${id}`).length, 1);
  for (const who of managers) await changeUser(who.id, { managerRights: null });
});

await check('an alert nobody has decided on outlasts three hundred newer ones', 1, async () => {
  await OPS.addOpsAlert(repository, { title: 'Waiting for a decision', body: 'x', link: '/admin?u=scan18', habit: true });
  for (let n = 0; n < 305; n += 1) await OPS.addOpsAlert(repository, { title: `News ${n}`, body: 'x', link: `/admin?n=${n}` });
  const waiting = async () => (await OPS.loadOpsInbox(repository)).filter((row) => row.link === '/admin?u=scan18').length;
  assert.equal(await waiting(), 1);
  assert.equal((await OPS.loadOpsInbox(repository)).length, 301);
  await OPS.resolveOpsAlerts(repository, '/admin?u=scan18');
  await OPS.addOpsAlert(repository, { title: 'One more', body: 'x', link: '/admin' });
  assert.equal(await waiting(), 0, 'decided, it goes like any other');
});

console.log('\nscan 18: all passed');
process.exit(0);
