/**
 * Smoke test for writes many people make to one document in the Cosmos store:
 * a forum everybody joins, a message two people react to, a want.
 *
 * The container here answers as Cosmos does - a replace with an old etag is
 * 412, a second create by one id is 409, a missing document is 404 - so what
 * is checked is the store's own code for losing a race.
 */
import assert from 'node:assert/strict';

const { CosmosRepository } = await import(new URL('../api/dist/api/src/data/cosmos-repository.js', import.meta.url));

let passed = 0;
const check = async (name, fn) => {
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
};
const refused = (code) => Object.assign(new Error(String(code)), { code });
const travel = () => new Promise((resolve) => { setTimeout(resolve, 1 + Math.random() * 4); });

function store() {
  const rows = new Map();
  let version = 0;
  const key = (name, partition, id) => `${name}/${partition}/${id}`;
  const partitionOf = { forums: 'id', messages: 'threadId', comments: 'listingId', wants: 'buyerId', waitlist: 'listingId', powerSales: 'sellerId', posts: 'channelId', wantSeekers: 'wantId', wantOffers: 'wantId', disputes: 'orderId', reviews: 'subjectId' };
  const put = (at, doc) => { version += 1; rows.set(at, { doc: structuredClone(doc), etag: `"${version}"` }); return { resource: structuredClone(doc) }; };
  const container = (name) => ({
    items: {
      async create(doc) {
        await travel();
        const at = key(name, doc[partitionOf[name]], doc.id);
        if (rows.has(at)) throw refused(409);
        return put(at, doc);
      },
    },
    item: (id, partition) => {
      const at = key(name, partition, id);
      return {
        async read() {
          await travel();
          const row = rows.get(at);
          return row ? { resource: structuredClone(row.doc), etag: row.etag } : { resource: undefined, etag: undefined };
        },
        async replace(doc, options) {
          await travel();
          const row = rows.get(at);
          if (!row) throw refused(404);
          assert.ok(options?.accessCondition?.condition, 'never a blind write');
          if (options.accessCondition.condition !== row.etag) throw refused(412);
          return put(at, doc);
        },
        async delete() {
          await travel();
          if (!rows.delete(at)) throw refused(404);
        },
      };
    },
  });
  const repository = new CosmosRepository({ endpoint: 'https://localhost:8081', key: 'a2V5', databaseId: 'test' });
  repository.container = container;
  return { repository, seed: (name, doc) => put(key(name, doc[partitionOf[name]], doc.id), doc), read: (name, partition, id) => rows.get(key(name, partition, id))?.doc };
}

await check('six people joining a forum while one is banned: all six are in, and the ban stands', async () => {
  const { repository, seed, read } = store();
  seed('forums', { id: 'f', memberIds: ['bad'], bannedIds: [] });
  await Promise.all([
    repository.mutateForum('f', (now) => ({ ...now, memberIds: now.memberIds.filter((id) => id !== 'bad'), bannedIds: [...now.bannedIds, 'bad'] })),
    ...[1, 2, 3, 4, 5, 6].map((n) => repository.mutateForum('f', (now) => ({ ...now, memberIds: [...now.memberIds, `u${n}`] }))),
  ]);
  const forum = read('forums', 'f', 'f');
  assert.deepEqual([...forum.memberIds].sort(), ['u1', 'u2', 'u3', 'u4', 'u5', 'u6']);
  assert.deepEqual(forum.bannedIds, ['bad']);
});

await check('messages, comments, wants and posts are each changed where they are kept, and none is lost', async () => {
  const { repository, seed, read } = store();
  const add = (now) => ({ ...now, n: now.n + 1 });
  for (const [name, method, partition] of [['messages', 'mutateMessage', 'threadId'], ['comments', 'mutateComment', 'listingId'], ['posts', 'mutatePost', 'channelId']]) {
    seed(name, { id: 'x', [partition]: 'p', n: 0 });
    await Promise.all([1, 2, 3].map(() => repository[method]('p', 'x', add)));
    assert.equal(read(name, 'p', 'x').n, 3, name);
  }
  seed('wants', { id: 'x', buyerId: 'p', n: 0 });
  await Promise.all([1, 2, 3].map(() => repository.mutateWant('x', 'p', add)));
  assert.equal(read('wants', 'p', 'x').n, 3);
  seed('waitlist', { id: 'x', listingId: 'p', n: 0 });
  await Promise.all([1, 2, 3].map(() => repository.mutateWaitlistEntry('x', 'p', add)));
  assert.equal(read('waitlist', 'p', 'x').n, 3);
  seed('powerSales', { id: 'x', sellerId: 'p', n: 0 });
  await Promise.all([1, 2, 3].map(() => repository.mutatePowerSale('p', 'x', add)));
  assert.equal(read('powerSales', 'p', 'x').n, 3);
});

await check('one that is gone is null, one left alone is not written, and a refusal reaches the caller', async () => {
  const { repository, seed } = store();
  assert.equal(await repository.mutateForum('nope', (now) => now), null);
  seed('forums', { id: 'f', name: 'Room' });
  assert.equal((await repository.mutateForum('f', () => null)).name, 'Room');
  await assert.rejects(repository.mutateForum('f', () => { throw new Error('banned'); }), /banned/);
});

await check('of two made by one id, one is made; taking away what is gone is no error', async () => {
  const { repository } = store();
  for (const [method, doc] of [
    ['createDispute', { id: 'd', orderId: 'o' }], ['createWantOffer', { id: 'o', wantId: 'w' }], ['createWantSeeker', { id: 's', wantId: 'w' }], ['createReview', { id: 'r', subjectId: 'u' }],
  ]) {
    const made = await Promise.all([repository[method](doc), repository[method](doc)]);
    assert.equal(made.filter(Boolean).length, 1, method);
  }
  assert.deepEqual((await Promise.all([repository.deleteWantSeeker('s', 'w'), repository.deleteWantSeeker('s', 'w')])).sort(), [false, true]);
  await repository.deleteDispute('o', 'd');
  await repository.deleteDispute('o', 'd');
});

console.log(`\n${passed} Cosmos write checks passed`);
