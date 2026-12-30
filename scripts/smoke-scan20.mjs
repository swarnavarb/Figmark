/**
 * Smoke test for the twentieth scan's fixes: a sign-up cut short never locks
 * an email out, a deleted account's name comes off what it wrote, days and
 * months are India's, no text is cut through an emoji, and accents do not eat
 * letters out of a username.
 * Run `npm run build:api && npm run build:fixtures` first.
 */
import assert from 'node:assert/strict';
import { C, changeUser, check, ctx, dist, fns, listing, newBuyer, repository, req, seller } from './race-kit.mjs';

const at = (file) => import(new URL(file, fns));
const api = (file) => import(new URL(`api/src/${file}`, dist));
const shared = (file) => import(new URL(`shared/${file}`, dist));
const [{ CosmosRepository }, { IdentifierTakenError }, { eraseAccount }, S, PF] = await Promise.all([
  api('data/cosmos-repository.js'), api('data/repository.js'), api('account-deletion.js'), at('social-routes.js'), at('profile-routes.js'),
]);
const [{ clip }, { GONE }, handles, payouts, preorder] = await Promise.all(['clip.js', 'parties.js', 'handles.js', 'payouts.js', 'preorder.js'].map(shared));
const to = (route, who, params, body) => route({ ...req({ headers: who?.headers ?? {}, params, body }), query: new URLSearchParams() }, ctx);
const ok = async (answer) => {
  const { status, jsonBody } = await answer;
  assert.ok(status < 300, `${status} ${JSON.stringify(jsonBody)}`);
  return jsonBody;
};

/* ── A sign-up cut short ─────────────────────────────────────────────────── */

const refused = (code) => Object.assign(new Error(`E${code}`), { code });

/** A Cosmos that goes away at the nth write: refusing it, or doing it and losing the answer. */
function store() {
  const rows = new Map();
  let version = 0;
  let writes = 0;
  let cut = null;
  let later = 0;
  const put = (key, doc) => {
    version += 1;
    rows.set(key, { doc: structuredClone(doc), etag: `"${version}"`, ts: Math.floor(Date.now() / 1000) });
    return { resource: { ...structuredClone(doc), _etag: `"${version}"` } };
  };
  const write = (run) => {
    writes += 1;
    const hit = cut && (cut.once ? writes === cut.at : writes >= cut.at);
    if (hit && !cut.lost) throw refused(429);
    const answer = run();
    if (hit) throw refused('ETIMEDOUT');
    return answer;
  };
  const container = (name) => ({
    items: {
      create: async (doc) => write(() => {
        if (rows.has(`${name}/${doc.id}`)) throw refused(409);
        return put(`${name}/${doc.id}`, doc);
      }),
      query: () => ({ fetchAll: async () => ({ resources: [] }) }),
    },
    item: (id) => {
      const key = `${name}/${id}`;
      return {
        read: async () => {
          if (cut?.reads && writes >= cut.at) throw refused(503);
          const row = rows.get(key);
          if (!row) throw refused(404);
          return { resource: { ...structuredClone(row.doc), _etag: row.etag, _ts: row.ts - later }, etag: row.etag };
        },
        replace: async (doc, options) => write(() => {
          const row = rows.get(key);
          if (!row) throw refused(404);
          if (options?.accessCondition && options.accessCondition.condition !== row.etag) throw refused(412);
          return put(key, doc);
        }),
        delete: async () => write(() => { if (!rows.delete(key)) throw refused(404); return {}; }),
      };
    },
  });
  const cosmos = new CosmosRepository({ endpoint: 'https://localhost:8081', key: 'a2V5', databaseId: 'test' });
  cosmos.container = container;
  return {
    cosmos, rows,
    cutAt: (n, how) => { writes = 0; cut = { at: n, ...how }; },
    mend: () => { cut = null; },
    wait: (seconds) => { later += seconds; },
  };
}
const person = (id, over = {}) => ({
  id, email: 'asha@example.com', phone: '+919812345678', displayName: 'Asha', username: 'asha', createdAt: new Date().toISOString(), ...over,
});

for (const [how, cut] of [['refused once', { once: true }], ['done, but the answer lost', { once: true, lost: true }], ['gone from then on', {}], ['gone, and not even readable', { reads: true }]]) {
  await check(`a sign-up cut short (${how}) never keeps the email from its owner`, 1, async () => {
    for (let n = 1; n <= 3; n += 1) {
      const { cosmos, cutAt, mend, wait } = store();
      cutAt(n, cut);
      const first = await cosmos.createUser(person('u1')).then(() => true, (error) => {
        assert.ok(!(error instanceof IdentifierTakenError), 'a failure is not "already registered"');
        return false;
      });
      mend();
      if (cut.once && !cut.lost) assert.equal(await cosmos.getUserByIdentifier('asha@example.com'), null);
      if (!first) {
        // At once when it could be tidied, and within a minute when it could not.
        const now = await cosmos.createUser(person('u2')).then(() => true, () => false);
        if (cut.once) assert.equal(now, true, `write ${n}: straight away`);
        if (!now) {
          wait(61);
          await cosmos.createUser(person('u2'));
        }
      }
      assert.equal((await cosmos.getUserByIdentifier('asha@example.com')).id, first ? 'u1' : 'u2');
      wait(3_600);
      await assert.rejects(cosmos.createUser(person('u3', { phone: null })), IdentifierTakenError, 'and it is theirs from then on');
      await assert.rejects(cosmos.createUser(person('u4', { email: 'other@example.com' })), IdentifierTakenError);
    }
  });
}
await check('a name or an address left behind by one goes to whoever asks next, and one in use never does', 1, async () => {
  const { cosmos, wait } = store();
  assert.equal(await cosmos.reserveHandle('asha', 'u1', false), true);
  assert.equal(await cosmos.reserveHandle('asha', 'u2', false), false, 'somebody may be signing up with it right now');
  wait(61);
  const both = await Promise.all([cosmos.reserveHandle('asha', 'u2', false), cosmos.reserveHandle('asha', 'u3', false)]);
  assert.deepEqual(both.sort(), [false, true], 'one of two who ask at once');
  const winner = (await cosmos.container('identifiers').item('@asha').read()).resource.userId;
  await cosmos.createUser(person(winner));
  wait(61);
  assert.equal(await cosmos.reserveHandle('asha', 'u9', false), false);
  const user = await cosmos.getUserById(winner);
  assert.equal(await cosmos.changeEmail(user, 'new@example.com'), true);
  assert.equal(await cosmos.changeEmail(await cosmos.getUserById(winner), 'new@example.com'), true, 'its own, asked for again');
});
await check('an email change that did not finish leaves neither address locked', 1, async () => {
  for (let n = 1; n <= 3; n += 1) {
    const { cosmos, cutAt, mend, wait } = store();
    await cosmos.createUser(person('u1'));
    const user = await cosmos.getUserById('u1');
    cutAt(n, {});
    await cosmos.changeEmail(user, 'new@example.com').catch(() => undefined);
    mend();
    wait(61);
    const has = (await cosmos.getUserById('u1')).email;
    const spare = has === 'new@example.com' ? 'asha@example.com' : 'new@example.com';
    await cosmos.createUser(person('u2', { email: spare, phone: null }));
    await assert.rejects(cosmos.createUser(person('u3', { email: has, phone: null })), IdentifierTakenError);
  }
});

/* ── A deleted account's name ────────────────────────────────────────────── */

await check('a deleted account keeps its words on other people\'s pages, and not its name', 1, async () => {
  const [leaver, stays] = [await newBuyer(), await newBuyer()];
  await changeUser(leaver.id, { displayName: 'Zubin Leaver' });
  await changeUser(stays.id, { displayName: 'Mira Stays' });
  const item = await listing();
  await ok(to(C.addCommentRoute, leaver, { id: item.id }, { body: 'Is the box included?' }));
  await ok(to(C.addCommentRoute, stays, { id: item.id }, { body: 'I want to know too' }));
  const when = new Date().toISOString();
  const row = (id, who, name, more = {}) => ({ id, authorId: who.id, authorName: name, body: 'hello', parentId: null, likedBy: [], createdAt: when, ...more });
  const sample = (await repository.listRecentPosts(1))[0];
  const post = await repository.createPost({
    ...sample, id: 'pst_leaver', channel: 'seller', channelId: seller.id, authorId: seller.id, createdAt: when, updatedAt: when, contest: null, referral: null, debate: null, poll: null,
    comments: [row('c1', leaver, 'Zubin Leaver'), row('c2', stays, 'Mira Stays', { parentId: 'c1', replyToName: 'Zubin Leaver' })],
    replyTo: null, guess: { listingId: item.id, answerMinor: 1, revealAt: when, guesses: [{ userId: leaver.id, name: 'Zubin Leaver', amountMinor: 5, at: when }] },
  });
  await ok(to(PF.writePageReviewRoute, leaver, { id: seller.id }, { rating: 5, body: 'Quick and careful with the box' }));
  await eraseAccount(leaver.id, repository);

  const kept = [await repository.getPost(post.channelId, post.id), await repository.listComments(item.id), await repository.listStoreReviews(seller.id)];
  assert.ok(!JSON.stringify(kept).includes('Zubin'), 'nowhere it is kept');
  const comments = (await ok(to(C.listingDetailRoute, stays, { id: item.id }))).comments;
  assert.deepEqual(comments.map((entry) => [entry.author.name, entry.authorName, entry.body]), [
    [GONE, GONE, 'Is the box included?'], ['Mira Stays', 'Mira Stays', 'I want to know too'],
  ]);
  const thread = (await ok(to(S.addPostCommentRoute, stays, { channel: post.channelId, id: post.id }, { body: 'Hello?' }))).comments;
  assert.equal(thread[0].author.name, GONE);
  assert.equal(thread[0].replies[0].replyToName, GONE);
  assert.equal(thread[0].replies[0].author.name, 'Mira Stays');
  assert.equal((await repository.listStoreReviews(seller.id)).filter((entry) => entry.authorName === GONE).length, 1, 'the stars still count');
});

/* ── Days, months, letters ───────────────────────────────────────────────── */

await check('a payout is on the day it is released in India', 1, () => {
  const held = (autoReleaseAt) => ({
    id: autoReleaseAt, itemName: 'x', buyerId: 'b', currency: 'INR', status: 'delivered', createdAt: autoReleaseAt, hold: { state: 'held', amountMinor: 1_000, autoReleaseAt },
  });
  const { upcoming } = payouts.payoutsOf([held('2027-01-05T18:29:59.000Z'), held('2027-01-05T18:30:00.000Z'), held('2027-01-06T17:00:00.000Z')], '2026-01-01');
  assert.deepEqual(upcoming.map(({ date, orders }) => [date, orders]), [['2027-01-05', 1], ['2027-01-06', 2]]);
});
await check('the release months start at the month it is in India', 1, () => {
  const [before, after] = [Date.parse('2026-12-31T18:29:00Z'), Date.parse('2026-12-31T18:31:00Z')];
  assert.equal(preorder.releaseMonths(before)[0], '2026-12');
  assert.deepEqual(preorder.releaseMonths(after).slice(0, 2), ['2027-01', '2027-02']);
  assert.equal(preorder.releaseMonths(after).length, preorder.releaseMonths(before).length);
});
await check('no text is cut through the middle of an emoji', 1, async () => {
  assert.equal(clip('abc😀def', 4), 'abc');
  assert.equal(clip('abc😀def', 5), 'abc😀');
  assert.equal(clip('👩‍🚀 hi', 3), '👩', 'nor left with a joiner to nothing');
  assert.equal(clip(undefined, 3), undefined);
  assert.equal(clip(null, 3), null);
  const long = `${'a'.repeat(599)}😀 and more`;
  const who = await newBuyer();
  await ok(to(PF.saveProfileRoute, who, {}, { bio: long }));
  const { bio } = await repository.getUserById(who.id);
  assert.equal(bio, 'a'.repeat(599));
  assert.ok(bio.isWellFormed());
});
await check('accents come off a suggested username, and the letters stay', 1, () => {
  for (const [name, username] of [['José Ñandú', 'jose_nandu'], ['Zoë Müller-Straße', 'zoe_muller_strasse'], ['Søren Ærø', 'soren_aero'], ['Asha Rao', 'asha_rao']]) {
    assert.equal(handles.suggestUsername(name), username);
  }
  assert.match(handles.suggestUsername('प्रिया'), /^user_/);
});

console.log('\nEverything the twentieth scan found stays fixed.');
process.exit(0);
