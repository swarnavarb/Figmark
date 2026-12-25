/**
 * "Show only my first name": what it hides, where the whole name stays, and
 * that names already written on old posts, comments and reviews follow it.
 *
 * Runs against the compiled API (`npm run build:api` first).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fixtures, useFixtures } from './fixtures.mjs';

process.env.FIGMARK_RATE_LIMITS = 'off';
const dist = new URL('../api/dist/', import.meta.url);
const names = await import(new URL('shared/names.js', dist));
await useFixtures();
const { getRepository } = await import(new URL('api/src/data/index.js', dist));
const { loginRoute, meRoute } = await import(new URL('api/src/functions/auth-routes.js', dist));
const { saveProfileRoute } = await import(new URL('api/src/functions/profile-routes.js', dist));
const { renameEverywhere } = await import(new URL('api/src/public-name.js', dist));
const repository = await getRepository();

let passed = 0;
async function check(name, run) { await run(); passed += 1; console.log(`  ok  ${name}`); }
const call = (route, body, token, method = 'POST') => route({
  method, params: {}, query: new URLSearchParams(), url: 'http://localhost/api',
  headers: new Headers(token ? { authorization: `Bearer ${token}` } : {}), json: async () => body, text: async () => JSON.stringify(body ?? ''),
}, { log() {}, error() {}, warn() {} });

await check('the first name is a real word, not a title or an initial', () => {
  for (const [whole, first] of [['Asha Rao', 'Asha'], ['  Dr. K. Priya  Nair ', 'Priya'], ['Madonna', 'Madonna'], ['R K', 'R'], ['प्रिया नायर', 'प्रिया'], ["D'Souza Anil", "D'Souza"], ['', '']]) {
    assert.equal(names.firstNameOf(whole), first);
  }
});

const signedIn = await call(loginRoute, { identifier: fixtures.DEMO_EMAIL, password: fixtures.DEMO_PASSWORD });
const { token } = signedIn.jsonBody;
const id = signedIn.jsonBody.user.id;
const row = await repository.getUserById(id);
names.setName(row, 'Asha Rao');
row.sellerProfile = { ...row.sellerProfile, storefrontName: 'Asha Rao' };
await repository.updateUser(row);
const [sample] = await repository.listRecentPosts(1);
const at = new Date().toISOString();
const post = (over) => repository.createPost({ ...sample, comments: [], replyTo: null, contest: null, guess: null, referral: null, debate: null, poll: null,
  channel: 'forum', channelId: 'forum_names', forumId: 'forum_names', authorId: id, authorName: 'Asha Rao', createdAt: at, updatedAt: at, ...over });
await post({ id: 'n_mine' });
await post({ id: 'n_shop', channel: 'seller', channelId: id, voice: 'store' });
await post({ id: 'n_theirs', authorId: 'usr_other', authorName: 'Ravi Rao', replyTo: { postId: 'n_mine', authorName: 'Asha Rao', body: 'x' },
  comments: [
    { id: 'c1', authorId: id, authorName: 'Asha Rao', body: 'hi', parentId: null, likedBy: [], createdAt: at },
    { id: 'c2', authorId: 'usr_other', authorName: 'Ravi Rao', body: 'yo', parentId: 'c1', replyToName: 'Asha Rao', likedBy: [], createdAt: at },
    { id: 'c3', authorId: id, authorName: 'Asha Rao', asStore: id, body: 'shop', parentId: null, likedBy: [], createdAt: at },
  ],
  guess: { listingId: 'x', answerMinor: 1, revealAt: at, guesses: [{ userId: id, name: 'Asha Rao', amountMinor: 5, at }, { userId: 'usr_other', name: 'Ravi Rao', amountMinor: 5, at }] } });
await repository.saveStoreReview({ id: 'rev_n', subjectId: 'usr_other', authorId: id, authorName: 'Asha Rao', authorHandle: null, rating: 5, body: 'good', createdAt: at, updatedAt: at });
const me = async () => (await call(meRoute, undefined, token, 'GET')).jsonBody.user;
const get = (key, channel = 'forum_names') => repository.getPost(channel, key);

await check('off unless ticked', async () => {
  const user = await me();
  assert.equal(user.displayName, 'Asha Rao');
  assert.equal(user.fullName, null);
});
await check('saving the rest of the page does not turn it on', async () => {
  await call(saveProfileRoute, { bio: 'Hello' }, token);
  assert.equal((await me()).fullName, null);
});
await check('ticked, others get the first name and the person keeps the whole one', async () => {
  const saved = await call(saveProfileRoute, { firstNameOnly: true }, token);
  assert.equal(saved.status, 200, JSON.stringify(saved.jsonBody));
  assert.ok(!JSON.stringify(saved.jsonBody).includes('Rao'));
  const user = await me();
  assert.equal(user.displayName, 'Asha');
  assert.equal(user.fullName, 'Asha Rao');
});
await check('what they wrote before follows, and nobody else is renamed', async () => {
  assert.equal((await get('n_mine')).authorName, 'Asha');
  const theirs = await get('n_theirs');
  assert.equal(theirs.authorName, 'Ravi Rao');
  assert.equal(theirs.replyTo.authorName, 'Asha');
  assert.deepEqual(theirs.comments.map((entry) => entry.authorName), ['Asha', 'Ravi Rao', 'Asha Rao'], 'a comment by the shop keeps the shop’s name');
  assert.equal(theirs.comments[1].replyToName, 'Asha');
  assert.deepEqual(theirs.guess.guesses.map((entry) => entry.name), ['Asha', 'Ravi Rao']);
  assert.equal((await repository.listStoreReviewsByAuthor(id)).find((entry) => entry.id === 'rev_n').authorName, 'Asha');
});
await check('the shop keeps its own name', async () => {
  assert.equal((await get('n_shop', id)).authorName, 'Asha Rao');
});
await check('people cannot be found by the hidden surname; operators can', async () => {
  const account = await repository.getUserById(id);
  account.sellerProfile = { ...account.sellerProfile, storefrontName: 'Toy Corner' };
  await repository.updateUser(account);
  assert.ok(!(await repository.searchUsers('asha rao', 50)).some((user) => user.id === id));
  assert.ok((await repository.pageUsers({ search: 'asha rao', limit: 50 })).users.some((user) => user.id === id));
});
await check('a new name from the Aadhaar keeps the choice', async () => {
  const account = { ...await repository.getUserById(id) };
  names.setName(account, 'Asha Kumari Rao');
  assert.equal(account.displayName, 'Asha');
  assert.equal(account.fullName, 'Asha Kumari Rao');
});
await check('unticked, the whole name is back everywhere', async () => {
  await call(saveProfileRoute, { firstNameOnly: false }, token);
  const user = await me();
  assert.equal(user.displayName, 'Asha Rao');
  assert.equal(user.fullName, null);
  assert.equal((await get('n_mine')).authorName, 'Asha Rao');
  assert.equal((await get('n_theirs')).comments[0].authorName, 'Asha Rao');
});
await check('nothing is rewritten when the name did not change', async () => {
  const before = (await get('n_mine')).updatedAt;
  await renameEverywhere(repository, await repository.getUserById(id), ['Asha Rao']);
  assert.equal((await get('n_mine')).updatedAt, before);
});
await check('the whole name is read only where the person or an operator sees it', () => {
  // A public route reading it would undo the setting.
  for (const file of ['catalog-routes', 'social-routes', 'message-routes', 'feed-routes', 'og-routes', 'want-routes', 'order-routes', 'share-routes']) {
    assert.ok(!/fullName/.test(readFileSync(new URL(`../api/src/functions/${file}.ts`, import.meta.url), 'utf8')), file);
  }
});

console.log(`\n${passed} checks passed`);
