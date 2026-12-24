/**
 * Smoke test for the two reads every feed leans on in the Cosmos store: the
 * shared window of recent posts, and several listings by id.
 *
 * Both exist to save queries, so the queries are counted; and both hand out
 * something kept, so what is checked is that it never hides a change.
 */
import assert from 'node:assert/strict';

const { CosmosRepository } = await import(new URL('../api/dist/api/src/data/cosmos-repository.js', import.meta.url));

let passed = 0;
const check = async (name, fn) => {
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
};

const post = (id, likeCount = 0) => ({ id, channelId: 'c', channel: 'seller', likeCount, createdAt: '2026-01-01T00:00:00.000Z' });

/** A repository over Maps, with every query and point read counted, and a gate to hold a query open. */
function store({ posts = [], listings = [] }) {
  const rows = { posts: new Map(posts.map((row) => [row.id, row])), listings: new Map(listings.map((row) => [row.id, row])) };
  const count = { queries: 0, points: 0 };
  const gate = { wait: null };
  const container = (name) => ({
    items: {
      query: (spec) => ({
        async fetchAll() {
          count.queries += 1;
          const params = Object.fromEntries(spec.parameters.map((entry) => [entry.name, entry.value]));
          const found = structuredClone([...rows[name].values()].filter((row) => !params['@ids'] || params['@ids'].includes(row.id)).slice(0, params['@limit']));
          if (gate.wait) await gate.wait;
          return { resources: found };
        },
      }),
      async create(doc) { rows[name].set(doc.id, structuredClone(doc)); return { resource: doc }; },
    },
    item: (id) => ({
      async read() { count.points += 1; return { resource: structuredClone(rows[name].get(id)), etag: 'e' }; },
      async replace(doc) { rows[name].set(id, structuredClone(doc)); return { resource: structuredClone(doc) }; },
    }),
  });
  const repository = new CosmosRepository({ endpoint: 'https://localhost:8081', key: 'a2V5', databaseId: 'test' });
  repository.container = container;
  return { repository, count, gate, rows };
}

const realNow = Date.now;
let clock = realNow();
Date.now = () => clock;
const settle = () => new Promise((resolve) => { setTimeout(resolve, 5); });

await check('a short ask and a long one share one read', async () => {
  const { repository, count } = store({ posts: [post('a'), post('b'), post('c')] });
  assert.equal((await repository.listRecentPosts(2)).length, 2);
  assert.equal((await repository.listRecentPosts(800)).length, 3);
  assert.equal(count.queries, 1);
});

await check('past its time the window is handed out at once and read again behind', async () => {
  const { repository, count, rows } = store({ posts: [post('a')] });
  await repository.listRecentPosts(800);
  rows.posts.set('b', post('b'));
  clock += 20_000;
  assert.equal((await repository.listRecentPosts(800)).length, 1, 'nobody waits');
  await settle();
  assert.equal((await repository.listRecentPosts(800)).length, 2, 'and the next reader has the new one');
  assert.equal(count.queries, 2);
});

await check('one too old to show is waited for', async () => {
  const { repository, rows } = store({ posts: [post('a')] });
  await repository.listRecentPosts(800);
  rows.posts.set('b', post('b'));
  clock += 60_000;
  assert.equal((await repository.listRecentPosts(800)).length, 2);
});

await check('a reaction or a post made during the read behind is not lost to it', async () => {
  const { repository, gate } = store({ posts: [post('a')] });
  await repository.listRecentPosts(800);
  clock += 20_000;
  let open;
  gate.wait = new Promise((resolve) => { open = resolve; });
  await repository.listRecentPosts(800);
  await repository.mutatePost('c', 'a', (current) => ({ ...current, likeCount: 5 }));
  assert.equal((await repository.listRecentPosts(800))[0].likeCount, 5);
  open();
  gate.wait = null;
  await settle();
  assert.equal((await repository.listRecentPosts(800))[0].likeCount, 5, 'still there once the read lands');

  clock += 20_000;
  gate.wait = new Promise((resolve) => { open = resolve; });
  await repository.listRecentPosts(800);
  const held = gate.wait;
  gate.wait = null;
  await repository.createPost(post('b'));
  assert.equal((await repository.listRecentPosts(800)).length, 2);
  open();
  await held;
  await settle();
  assert.equal((await repository.listRecentPosts(800)).length, 2, 'the read from before the post does not replace it');
});

await check('listings come in one query, then as point reads once their shop is known', async () => {
  const listings = ['x', 'y', 'z'].map((id) => ({ id, sellerId: 's', priceMinor: 100 }));
  const { repository, count } = store({ listings });
  const ids = async (list) => (await repository.listListingsByIds(list)).map((row) => row.id).sort();
  assert.deepEqual(await ids(['x', 'y', 'x', 'gone']), ['x', 'y']);
  assert.deepEqual(count, { queries: 1, points: 0 });
  assert.deepEqual(await ids(['x', 'y', 'z']), ['x', 'y', 'z']);
  assert.deepEqual(count, { queries: 2, points: 2 });
  assert.deepEqual(await ids([]), []);
  assert.deepEqual(count, { queries: 2, points: 2 });
});

Date.now = realNow;
console.log(`\n${passed} feed read checks passed`);
