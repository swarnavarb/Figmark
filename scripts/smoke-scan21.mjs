/**
 * Smoke test for the twenty-first scan's fixes: search reads past accents and
 * curly quotes, a big shop's page and deal picker hold every item, the wanted
 * board, channels, forums, a person's posts and saved posts go all the way
 * back, a pin is never lost, and a hunt is matched in any script - but not
 * with what cannot be bought, nor told to a shop that could not answer.
 * Run `npm run build:api && npm run build:fixtures` first.
 */
import assert from 'node:assert/strict';
import { C, check, ctx, dist, fns, listing, newBuyer, repository, req, seller } from './race-kit.mjs';

const at = (file) => import(new URL(file, fns));
const [S, W, M, F, { CosmosRepository }, { foldText }, catalog] = await Promise.all([
  at('social-routes.js'), at('want-routes.js'), at('message-routes.js'), at('feed-routes.js'),
  import(new URL('api/src/data/cosmos-repository.js', dist)), import(new URL('shared/fold.js', dist)),
  import(new URL('shared/catalog.js', dist)),
]);
const to = (route, who, params, body, query = {}) =>
  route({ ...req({ headers: who?.headers ?? {}, params, body }), query: new URLSearchParams(query) }, ctx);
const ok = async (answer) => {
  const { status, jsonBody } = await answer;
  assert.ok(status < 300, `${status} ${JSON.stringify(jsonBody)}`);
  return jsonBody;
};
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const base = await repository.getListing((await listing()).id);
let made = 0;
const item = async (over) => {
  made += 1;
  const row = { ...structuredClone(base), id: `scan21-${made}`, createdAt: ago(0), updatedAt: ago(0), ...over };
  await repository.createListing(row);
  return row;
};
const shop = (await repository.getUserById(seller.id)).sellerProfile.username;
const ids = (cards) => cards.map((card) => card.post.id);

/* ── Search ──────────────────────────────────────────────────────────────── */

await check('a word and its accented self are the same word to a search', 1, async () => {
  const plain = await item({ title: 'Pokemon tin zzaccent' });
  const accented = await item({ title: 'Pokémon plush zzaccent' });
  const curly = await item({ title: 'Levi’s 501 zzaccent' });
  const found = async (q) => (await ok(to(C.feedRoute, null, {}, undefined, { q }))).listings.map((row) => row.id).sort();
  for (const q of ['pokemon zzaccent', 'Pokémon zzaccent', 'POKE\u0301MON zzaccent']) assert.deepEqual(await found(q), [plain.id, accented.id].sort(), q);
  for (const q of ["levi's zzaccent", 'levi’s zzaccent']) assert.deepEqual(await found(q), [curly.id], q);
});
await check('only European accents come off: the marks of other scripts are part of the word', 1, () => {
  assert.equal(foldText('Haikyū!! Ærø Straße ＦＵＬＬ'), 'haikyu!! aero strasse full');
  for (const word of ['गुड़िया', 'ガンダム', 'โมเดล', 'தமிழ்']) assert.equal(foldText(word), word.normalize('NFKC'));
  assert.notEqual(foldText('カ'), foldText('ガ'));
  const row = { title: 'ガンダム', description: '', category: '', tags: [] };
  assert.equal(catalog.matchesSearch(row, 'カンタム'), false);
  assert.equal(catalog.matchesSearch(row, 'ｶﾞﾝﾀﾞﾑ'), true, 'half-width or full');
});
await check('people are found with or without the accent', 1, async () => {
  const jose = await newBuyer();
  await repository.updateUser({ ...(await repository.getUserById(jose.id)), displayName: 'José Zzñandú' });
  const me = await newBuyer();
  for (const q of ['zznandu', 'José', 'ZZÑANDÚ']) {
    assert.ok((await ok(to(S.socialSearchRoute ?? S.searchRoute, me, {}, undefined, { q }))).people.some((row) => row.id === jose.id), q);
  }
});
await check('rows saved before the key existed get it once, and a save in between wins', 1, async () => {
  const rows = new Map([
    ['listings/a', { id: 'a', sellerId: 's', title: 'Pokémon', description: '', category: 'Cards', tags: [], searchKey: 'pokémon', _etag: '1' }],
    ['listings/b', { id: 'b', sellerId: 's', title: 'Edited', description: '', category: 'Cards', tags: [], _etag: '1' }],
    ['users/u', { id: 'u', displayName: 'José', username: 'jose', searchKey: 'josé', _etag: '1' }],
  ]);
  const cosmos = new CosmosRepository({ endpoint: 'https://localhost:8081', key: 'a2V5', databaseId: 'test' });
  cosmos.container = (name) => ({
    items: {
      query: ({ query }) => ({ fetchAll: async () => {
        assert.match(query, /NOT IS_DEFINED\(c\.searchFold\)/);
        const resources = [...rows].filter(([key, row]) => key.startsWith(name) && row.searchFold === undefined).map(([, row]) => structuredClone(row));
        if (rows.get('listings/b')._etag === '1') rows.get('listings/b')._etag = '2';
        return { resources };
      } }),
    },
    item: (id, partition) => ({ replace: async (doc, { accessCondition }) => {
      const key = `${name}/${id}`;
      assert.equal(partition, name === 'listings' ? 's' : id);
      if (rows.get(key)._etag !== accessCondition.condition) throw Object.assign(new Error('changed'), { code: 412 });
      rows.set(key, { ...structuredClone(doc), _etag: '9' });
    } }),
  });
  assert.equal(await cosmos.foldOldSearchKeys(10), 2, 'the one changed since is left alone');
  assert.match(rows.get('listings/a').searchFold, /^pokemon\n/);
  assert.equal('searchKey' in rows.get('listings/a'), false, 'and the old key goes');
  assert.equal(rows.get('users/u').searchFold, 'jose\njose');
  assert.equal(await cosmos.foldOldSearchKeys(10), 1, 'it is written the next time');
  assert.equal(await cosmos.foldOldSearchKeys(10), 0);
});

/* ── A big shop ──────────────────────────────────────────────────────────── */

await check('a shop with hundreds of newer items still shows its oldest, on its page and in the deal picker', 1, async () => {
  const old = await item({ title: 'The oldest thing here', createdAt: ago(500_000) });
  for (let n = 0; n < 220; n += 1) await item({ title: `Sold ${n}`, status: 'sold_out', quantityAvailable: 0, createdAt: ago(400_000 - n) });
  const page = await ok(to(M.publicProfileRoute, null, { handle: shop }));
  assert.ok(page.listings.some((row) => row.id === old.id));
  assert.equal(page.counts.listings, page.listings.length);
  const buyer = await newBuyer();
  const handle = (await repository.getUserById(buyer.id)).username;
  await ok(to(M.sendMessageRoute, buyer, { handle: shop }, { body: 'hi' }));
  const { items } = await ok(to(M.dealItemsRoute, seller, { handle }, undefined, { as: shop }));
  assert.ok(items.some((row) => row.id === old.id));
});

/* ── Channels and forums ─────────────────────────────────────────────────── */

const sample = (await repository.listRecentPosts(1))[0];
const post = (id, channel, channelId, author, createdAt, over = {}) => repository.createPost({
  ...structuredClone(sample), id, channel, channelId, authorId: author.id, authorName: author.name, body: `post ${id}`, createdAt, updatedAt: createdAt,
  comments: [], contest: null, referral: null, debate: null, poll: null, guess: null, listingId: null, pinned: false, asStore: null, wallOf: null, wallPostId: null, ...over,
});
const { forum } = await ok(to(S.createForumRoute, seller, {}, { name: 'Scan twenty one', description: 'A long one' }));
const writer = { ...(await newBuyer()), name: 'Racer' };

/** Every page of a room, newest to oldest. */
async function wholeRoom(who, id) {
  const first = await ok(to(S.channelThreadRoute, who, { id }));
  const pages = [first];
  for (let older = first.older; older; older = pages.at(-1).older) {
    assert.ok(pages.length < 10, 'it ends');
    pages.push(await ok(to(S.channelThreadRoute, who, { id }, undefined, { before: older })));
  }
  return { first, all: pages.flatMap((page) => ids(page.posts)) };
}

await check('a forum is read back to its first post, with nothing twice and nothing missed', 1, async () => {
  const wanted = [];
  await post('first-ever', 'forum', forum.id, writer, ago(90_000), { pinned: true });
  // Several written in the same millisecond, either side of where a page ends.
  for (let n = 0; n < 240; n += 1) {
    const id = `long-${String(n).padStart(3, '0')}`;
    wanted.push(id);
    await post(id, 'forum', forum.id, writer, ago(80_000 - Math.floor(n / 7)));
  }
  const { first, all } = await wholeRoom(writer, forum.id);
  assert.equal(first.posts.length, 100);
  assert.deepEqual([...all].sort(), ['first-ever', ...wanted].sort());
  assert.equal(new Set(all).size, all.length);
  assert.equal(first.channel.postCount, 241, 'and it is counted whole');
  const { forums } = await ok(to(S.listForumsRoute, writer, {}));
  assert.equal(forums.find((row) => row.id === forum.id).postCount, 241);
});
await check('what was pinned long ago is still sent, and still counts to the three', 1, async () => {
  const room = await ok(to(S.channelThreadRoute, writer, { id: forum.id }));
  assert.deepEqual(ids(room.pinned), ['first-ever']);
  const pin = (id) => to(S.pinPostRoute, seller, { channel: forum.id, id }, {});
  assert.deepEqual([(await pin('long-239')).status, (await pin('long-238')).status, (await pin('long-237')).status], [200, 200, 409]);
  const again = await ok(to(S.channelThreadRoute, writer, { id: forum.id }));
  assert.deepEqual(ids(again.pinned), ['first-ever'], 'the two on the page are not sent twice');
  await ok(pin('first-ever'));
  assert.notEqual((await ok(to(S.channelThreadRoute, writer, { id: forum.id }))).stamp, again.stamp, 'a refresh hears that an old pin went');
  assert.equal((await pin('long-237')).status, 200);
});
await check('a shop channel goes back as far, and only for those inside', 1, async () => {
  for (let n = 0; n < 130; n += 1) await post(`chan-${n}`, 'seller', seller.id, { id: seller.id, name: 'Shop' }, ago(70_000 - n));
  const { first, all } = await wholeRoom(seller, seller.id);
  assert.ok(Array.from({ length: 130 }, (_, n) => `chan-${n}`).every((id) => all.includes(id)));
  assert.equal(first.channel.postCount, all.length);
  const outside = await newBuyer();
  const door = await ok(to(S.channelThreadRoute, outside, { id: seller.id }));
  assert.deepEqual([door.locked, door.posts.length, door.older, door.pinned], [true, 0, null, []]);
  assert.equal(door.channel.postCount, all.length);
  const page = await ok(to(S.channelThreadRoute, outside, { id: seller.id }, undefined, { before: first.older }));
  assert.deepEqual([page.posts, page.older], [[], null]);
});
await check("a person's own posts and the ones they saved all show, a page at a time", 1, async () => {
  const first = await ok(to(S.personPostsRoute, null, { id: writer.id }));
  assert.deepEqual([first.posts.length, first.total], [30, 241]);
  const seen = ids(first.posts);
  for (let older = first.older; older;) {
    const page = await ok(to(S.personPostsRoute, null, { id: writer.id }, undefined, { before: older }));
    seen.push(...ids(page.posts));
    older = page.older;
  }
  assert.equal(seen.length, 241);
  assert.equal(new Set(seen).size, 241);
  const me = await repository.getUserById(writer.id);
  const saved = seen.slice(0, 130).map((postId, n) => ({ channelId: forum.id, postId, savedAt: ago(n) }));
  await repository.updateUser({ ...me, feedPrefs: { ...(me.feedPrefs ?? {}), saved } });
  const kept = [];
  for (let older = ''; older !== null;) {
    const page = await ok(to(F.savedPostsRoute, writer, {}, undefined, older ? { before: older } : {}));
    assert.ok(page.posts.every((card) => card.saved));
    kept.push(...ids(page.posts));
    older = page.older;
  }
  assert.deepEqual(kept, saved.map((ref) => ref.postId));
});

/* ── The wanted board ────────────────────────────────────────────────────── */

const ask = async (who, title, category = 'Statues') => (await ok(to(W.wantPostRoute, who, {}, { title, category, details: 'looking' }))).want;
const matchesOf = async (want) =>
  (await ok(to(W.wantReadRoute, null, { id: want.id }, undefined, { buyer: want.buyerId }))).matches.map((row) => row.title);

await check('the board goes past its first fifty, and its search looks through all of it', 1, async () => {
  const buyer = await newBuyer();
  const one = await ask(buyer, 'Zebra striped rabbit Pokémon');
  const row = await repository.getWant(one.id, buyer.id);
  await repository.saveWant({ ...row, createdAt: ago(5_000) });
  for (let n = 0; n < 70; n += 1) await repository.createWant({ ...row, id: `hunt-${n}`, title: `Hunt ${n}`, createdAt: ago(4_000 - n) });
  const board = (query) => ok(to(W.wantsBoardRoute, null, {}, undefined, query));
  const first = await board({});
  assert.deepEqual([first.wants.length, first.more], [50, true]);
  const wider = await board({ limit: 100 });
  assert.ok(wider.wants.some((want) => want.id === one.id));
  assert.equal(wider.more, false);
  assert.deepEqual((await board({ q: 'zebra STRIPED' })).wants.map((want) => want.id), [one.id]);
  assert.deepEqual((await board({ q: 'rabbit pokemon' })).wants.map((want) => want.id), [one.id]);
  for (const limit of ['-5', 'x', '1e9', '0']) assert.ok((await board({ limit })).wants.length >= 50, limit);
});
await check('a hunt is matched whatever script it is written in', 1, async () => {
  for (const [listed, hunted] of [
    ['ロロノア ゾロ フィギュア', 'ゾロのフィギュア'], ['初音ミク 雪ミク 2024', '雪ミク'], ['गोकू मूर्ति बड़ी', 'गोकू मूर्ति'], ['Фигурка Сейлор Мун', 'Сейлор Мун'], ['Poké Ball replica zzq', 'poke ball zzq'],
  ]) {
    await item({ title: listed, category: 'Statues' });
    assert.ok((await matchesOf(await ask(await newBuyer(), hunted))).includes(listed), hunted);
  }
  assert.deepEqual(await matchesOf(await ask(await newBuyer(), '鬼滅の刃')), []);
});
await check('what is past its date is not offered as a match', 1, async () => {
  await item({ title: 'Zyzzyva beetle bronze', category: 'Statues', expiresAt: ago(60) });
  assert.deepEqual(await matchesOf(await ask(await newBuyer(), 'Zyzzyva beetle')), []);
  await item({ title: 'Zyzzyva beetle silver', category: 'Statues' });
  assert.deepEqual(await matchesOf(await ask(await newBuyer(), 'Zyzzyva beetle')), ['Zyzzyva beetle silver']);
});
await check('a shop is told of a hunt it can answer, and not of one by somebody it cannot write to', 1, async () => {
  const told = async () => (await repository.listNotifications(seller.id, 500)).filter((row) => row.kind === 'want_matched').length;
  const friend = await newBuyer();
  const stranger = await newBuyer();
  await ok(to(M.blockRoute, stranger, { handle: shop }, { block: true }));
  const before = await told();
  await ask(stranger, 'Zyzzyva beetle silver');
  assert.equal(await told(), before);
  await ask(friend, 'Zyzzyva beetle silver, second one');
  assert.equal(await told(), before + 1);
});

console.log('\nEverything the twenty-first scan found stays fixed.');
process.exit(0);
