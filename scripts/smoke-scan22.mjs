/**
 * Smoke test for the twenty-second scan's fixes: a pre-order taken off sale goes
 * back up, a change to many listings is never cut short and leaves booking
 * amounts, deals and pieces making sense, an import sent again makes no
 * duplicates, ended items do not hide live ones, and long lists go all the way
 * back. Run `npm run build:api && npm run build:fixtures` first.
 */
import assert from 'node:assert/strict';
import { C, O, check, ctx, dist, fns, listing, newBuyer, repository, req, seller } from './race-kit.mjs';

const at = (file) => import(new URL(file, fns));
const [S, W, D, K, deals, pieces, tags, payments] = await Promise.all([
  at('social-routes.js'), at('want-routes.js'), at('seller-desk-routes.js'), at('service-work-routes.js'),
  ...['deals', 'pieces', 'shop-tags', 'payments'].map((name) => import(new URL(`shared/${name}.js`, dist))),
]);
const { saveSuspended } = await import(new URL('api/src/moderation.js', dist));
const to = (route, who, params, body, query = {}) =>
  route({ ...req({ headers: who?.headers ?? {}, params, body }), query: new URLSearchParams(query) }, ctx);
const ok = async (answer) => {
  const { status, jsonBody } = await answer;
  assert.ok(status < 300, `${status} ${JSON.stringify(jsonBody)}`);
  return jsonBody;
};
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const ahead = (days) => ago(-days * 1440);
const base = await repository.getListing((await listing()).id);
let made = 0;
const item = async (over = {}) => {
  made += 1;
  const row = { ...structuredClone(base), id: `scan22-${made}`, title: `Scan item ${made}`, createdAt: ago(0), updatedAt: ago(0), ...over };
  await repository.createListing(row);
  return row;
};
const get = (id) => repository.getListing(id);
const batch = (items) => to(D.batchListingsRoute, seller, {}, { items });
const reprice = async (id, priceMinor) => {
  assert.equal((await ok(batch([{ id, edit: { priceMinor } }]))).done, 1);
  return get(id);
};

/* ── Several listings at once ────────────────────────────────────────────── */

const preOrder = (over = {}) => ({ fillThreshold: 10, filledCount: 2, cutoffAt: ahead(20), closedAt: null, ...over });
await check('a pre-order taken off sale goes back up, until its bookings close', 1, async () => {
  const row = await item({ preOrder: preOrder(), expiresAt: ahead(20) });
  await ok(batch([{ id: row.id, expire: true }]));
  assert.equal(payments.isOffSale(await get(row.id)), true);
  assert.equal((await ok(batch([{ id: row.id, edit: { expiresAt: null } }]))).done, 1);
  const back = await get(row.id);
  assert.equal(payments.isOffSale(back), false);
  assert.equal(back.expiresAt, row.preOrder.cutoffAt);
});
await check('one whose bookings have closed is said to be closed, not back on sale', 1, async () => {
  const row = await item({ preOrder: preOrder({ cutoffAt: ago(60) }), expiresAt: ago(60) });
  const answer = await ok(batch([{ id: row.id, edit: { expiresAt: null } }]));
  assert.equal(answer.failed, 1);
  assert.match(answer.results[0].message, /Reopen bookings/);
  // Its form still saves: a new title is not a request to sell.
  await ok(to(C.editListingRoute, seller, { id: row.id }, { title: 'New name', expiresAt: null }));
  assert.equal((await get(row.id)).title, 'New name');
});
await check('a live pre-order keeps its own clock whatever the form sends', 1, async () => {
  const row = await item({ preOrder: preOrder(), expiresAt: ahead(20) });
  await ok(to(C.editListingRoute, seller, { id: row.id }, { title: 'Same clock', expiresAt: ahead(90) }));
  assert.equal((await get(row.id)).expiresAt, row.expiresAt);
});
await check('more than a hundred at once is refused, never cut short', 1, async () => {
  const many = Array.from({ length: 101 }, (_, n) => `none-${n}`);
  assert.equal((await batch(many.map((id) => ({ id, expire: true })))).status, 400);
  assert.equal((await to(D.answerOrdersRoute, seller, {}, { ids: many, action: 'received' })).status, 400);
});
await check('a price cut keeps the booking amount under the price, at the share it was', 1, async () => {
  const row = await item({ priceMinor: 100_000, advanceFlatMinor: 50_000, advancePercent: null });
  assert.equal((await reprice(row.id, 80_000)).advanceFlatMinor, 50_000, 'one that still fits is left alone');
  assert.equal((await reprice(row.id, 40_000)).advanceFlatMinor, 25_000);
});
await check('a price rise never turns a deal\'s end into a price cut', 1, async () => {
  const row = await item({ priceMinor: 100_000, expiresAt: null, afterDeal: { at: ahead(2), priceMinor: 120_000 } });
  assert.equal((await reprice(row.id, 110_000)).afterDeal.priceMinor, 120_000);
  const raised = await reprice(row.id, 150_000);
  assert.ok(raised.afterDeal.priceMinor > raised.priceMinor);
  assert.equal(raised.afterDeal.at, row.afterDeal.at);
  // Nothing dearer is allowed: the deal goes rather than ending where it started.
  assert.equal(deals.inStepWithPrice({ priceMinor: 1_00_00_000_00, afterDeal: { at: ahead(1), priceMinor: 120_000 } }, 100_000).afterDeal, null);
});
await check('a photo sold piece by piece moves every piece still for sale', 1, async () => {
  const piece = (id, priceMinor, over = {}) => ({ id, title: id, priceMinor, boxes: [], ...over });
  const row = await item({
    priceMinor: 100_000, quantityAvailable: 2, quantityMode: 'fixed',
    pieces: [piece('a', 100_000), piece('b', 250_000), piece('c', 50_000, { soldAt: ago(5), soldOrderId: 'ord_x' })],
  });
  const now = await reprice(row.id, 110_000);
  assert.deepEqual(now.pieces.map((entry) => entry.priceMinor), [110_000, 275_000, 50_000]);
  assert.equal(now.priceMinor, 110_000);
  assert.equal(now.priceHistory.at(-1).priceMinor, 110_000);
  // The item's own form still leaves the price to its pieces.
  await ok(to(C.editListingRoute, seller, { id: row.id }, { priceMinor: 900_000 }));
  assert.equal((await get(row.id)).priceMinor, 110_000);
  assert.equal(pieces.fromPriceMinor(now.pieces), 110_000);
});

/* ── Import ──────────────────────────────────────────────────────────────── */

await check('a spreadsheet row sent again is the draft it already made', 1, async () => {
  const send = (key, title) => ok(to(D.saveDraftRoute, seller, {}, { form: { title, price: '10' }, imported: true, key }));
  const one = await send('run1|1|a', 'Row A');
  assert.equal((await send('run1|1|a', 'Row A')).draft.id, one.draft.id);
  assert.notEqual((await send('run1|2|a', 'Row A')).draft.id, one.draft.id, 'two rows alike are two drafts');
  assert.notEqual((await send('run2|1|a', 'Row A')).draft.id, one.draft.id, 'another day is another draft');
  const drafts = (await ok(to(D.listDraftsRoute, seller, {}))).drafts.filter((draft) => draft.title === 'Row A');
  assert.equal(drafts.length, 3);
});

/* ── The Shop feed ───────────────────────────────────────────────────────── */

await check('ended items never take the place of live ones, and nothing past 400 is lost', 1, async () => {
  for (let n = 0; n < 130; n += 1) await item({ title: `Zzended ${n}`, category: 'Books', expiresAt: ago(1), createdAt: ago(1), priceMinor: 1_000 });
  await item({ title: 'Zzended pre', category: 'Books', preOrder: preOrder({ closedAt: ago(2) }), expiresAt: ahead(5) });
  for (let n = 0; n < 450; n += 1) await item({ title: `Zzlive ${n}`, category: 'Books', createdAt: ago(100 + n), priceMinor: 100_000 + n * 100 });
  const feed = (query) => ok(to(C.feedRoute, null, {}, undefined, { category: 'Books', ...query }));
  for (const sort of ['newest', 'price_asc']) {
    const first = await feed({ sort });
    assert.equal(first.listings.filter((row) => row.title.startsWith('Zzlive')).length, first.listings.length, sort);
    assert.equal(first.listings.length, 100, sort);
  }
  const seen = new Set();
  let after;
  for (let page = 1; page <= 10; page += 1) {
    const part = await feed(page === 1 ? {} : { limit: String(page * 100), after });
    part.listings.forEach((row) => seen.add(row.title));
    after = part.next;
    if (!after) break;
  }
  for (let n = 0; n < 450; n += 1) assert.ok(seen.has(`Zzlive ${n}`), `Zzlive ${n}`);
});
await check('a search still shows what has ended, after all that can be bought', 1, async () => {
  const gone = await item({ title: 'Zqsearch gone', expiresAt: ago(1), createdAt: ago(0) });
  const sold = await item({ title: 'Zqsearch sold', status: 'sold_out', quantityAvailable: 0, createdAt: ago(0) });
  const live = await item({ title: 'Zqsearch live', createdAt: ago(500) });
  const { listings } = await ok(to(C.feedRoute, null, {}, undefined, { q: 'zqsearch' }));
  assert.equal(listings[0].id, live.id);
  assert.deepEqual(listings.slice(1).map((row) => row.ended).sort(), ['expired', 'sold_out']);
  assert.deepEqual(new Set(listings.map((row) => row.id)), new Set([gone.id, sold.id, live.id]));
});

/* ── Wanted ──────────────────────────────────────────────────────────────── */

await check('a hunt finds an exact match nobody has looked at yet', 1, async () => {
  for (let n = 0; n < 230; n += 1) await item({ title: `Crowd ${n}`, category: 'Figures', viewCount: 900, likeCount: 500 });
  const rare = await item({ title: 'Qwyjibo resin statue', category: 'Figures', viewCount: 0, likeCount: 0 });
  await item({ title: 'Qwyjibo resin statue', category: 'Figures', expiresAt: ago(1) });
  await item({ title: 'Qwyjibo resin statue', category: 'Figures', unlisted: true });
  await item({ title: 'Qwyjibo resin statue', category: 'Figures', visibleAt: ahead(1) });
  const buyer = await newBuyer();
  const { want } = await ok(to(W.wantPostRoute, buyer, {}, { title: 'Qwyjibo resin statue', category: 'Figures' }));
  const { matches } = await ok(to(W.wantReadRoute, buyer, { id: want.id }));
  assert.equal(matches[0].id, rare.id, 'the exact one first');
  assert.equal(matches.filter((row) => row.title === rare.title).length, 1, 'and nothing that cannot be bought');
});
await check('a new listing is held up against every open hunt, and tells everybody it answers', 1, async () => {
  const askers = [];
  for (let n = 0; n < 25; n += 1) askers.push(await newBuyer());
  for (const asker of askers) await ok(to(W.wantPostRoute, asker, {}, { title: 'Vexillum pin', category: 'Figures' }));
  const [sample] = await repository.listOpenWants({ category: 'Figures', limit: 1 });
  for (let n = 0; n < 220; n += 1) {
    await repository.createWant({ ...structuredClone(sample), id: `wnt_scan22_${n}`, title: `Nothing like it ${n}`, createdAt: ahead(0.01), updatedAt: ahead(0.01) });
  }
  const row = await item({ title: 'Vexillum pin, silver', category: 'Figures' });
  assert.equal(await W.alertWantsListed(repository, row, 'Shop'), 25);
});

/* ── Long lists ──────────────────────────────────────────────────────────── */

await check('a shop\'s Posts go back to its first, and a suspended shop\'s are not served', 1, async () => {
  const reader = await newBuyer();
  const owner = await newBuyer();
  const [sample] = await repository.listRecentPosts(1);
  for (let n = 0; n < 130; n += 1) {
    await repository.createPost({
      ...structuredClone(sample), id: `scan22-post-${n}`, channel: 'seller', channelId: owner.id, authorId: owner.id, body: `P${n}`, reach: 'feed',
      createdAt: ago(n + 1), updatedAt: ago(n + 1), comments: [], reactions: Array.from({ length: 20 }, (_, i) => ({ userId: `fan${i}`, kind: 'like', at: ago(1) })),
      contest: null, referral: null, debate: null, poll: null, guess: null, drop: null, listingId: null,
    });
  }
  const page = (before) => ok(to(S.shopFeedRoute, reader, { id: owner.id }, undefined, before ? { before } : {}));
  const first = await page();
  const second = await page(first.older);
  assert.equal(second.older, null);
  assert.equal(new Set([...first.posts, ...second.posts].map((card) => card.post.id)).size, 130);
  const trending = async () => (await ok(to(S.trendingRoute, reader, {}))).posts.filter((card) => card.post.channelId === owner.id).length;
  assert.ok(await trending() > 0);
  await saveSuspended(repository, 'test', (ids) => [...ids, owner.id]);
  assert.deepEqual(await page(), { posts: [], older: null });
  assert.equal(await trending(), 0);
});
await check('a company\'s channel goes back to its first message', 1, async () => {
  const ownerId = 'usr_fwd_lotus';
  // Three to a moment, so the edge of a page falls among messages written together.
  for (let n = 0; n < 200; n += 1) {
    const when = ago(5_000 - Math.floor(n / 3));
    await repository.saveServiceWork({
      id: `msg_scan22_${n}`, type: 'chat', storeId: `forwarder:${ownerId}`, authorId: ownerId, authorName: 'Lotus', voice: 'company', body: `M${n}`, createdAt: when, updatedAt: when,
    });
  }
  const page = (before) => ok(to(K.channelRoute, null, { kind: 'forwarder', ownerId }, undefined, before ? { before } : {}));
  const seen = new Set();
  let before;
  for (let turn = 0; turn < 5; turn += 1) {
    const part = await page(before);
    part.messages.forEach((message) => seen.add(message.id));
    before = part.older;
    if (!before) break;
  }
  assert.equal(before, null);
  for (let n = 0; n < 200; n += 1) assert.ok(seen.has(`msg_scan22_${n}`), `message ${n}`);
});
await check('a busy shop can still pick what it bought to raise a dispute on', 1, async () => {
  const buyer = await newBuyer();
  const placed = (await ok(to(C.createOrderRoute, buyer, { id: (await item()).id }, { listingId: `scan22-${made}`, quantity: 1 }))).order;
  const sample = await repository.getOrder(placed.id);
  await repository.createOrder({ ...structuredClone(sample), id: 'scan22-mine', buyerId: seller.id, sellerId: buyer.id, createdAt: ago(900), placedAt: ago(900) });
  for (let n = 0; n < 230; n += 1) await repository.createOrder({ ...structuredClone(sample), id: `scan22-sale-${n}`, createdAt: ago(n), placedAt: ago(n) });
  const { orders } = await ok(to(O.myDisputesRoute, seller, {}));
  assert.ok(orders.some((row) => row.id === 'scan22-mine'));
});
await check('a tag and its accented self are one tag', 1, () => {
  assert.equal(tags.tagKey('Pokémon'), 'pokemon');
  assert.equal(tags.tagKey('Pokémon Cards'), tags.tagKey('pokemon card'));
  assert.equal(tags.tagKey('गुड़िया'), tags.tagKey('गुड़िया'));
});

console.log('\nEverything the twenty-second scan found stays fixed.');
process.exit(0);
