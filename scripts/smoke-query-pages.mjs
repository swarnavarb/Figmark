/**
 * How many times a sorted read goes to the database and back.
 *
 * The other Cosmos tests stand in for the containers, which leaves out the one
 * thing checked here: the SDK reads a query sorted across partitions ten rows
 * a trip unless it is told otherwise, so the feed's hundred items were ten
 * trips, one after another, to a database a country away. So this runs the
 * real SDK against a small server that answers as Cosmos does, and counts.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

const { CosmosRepository } = await import(new URL('../api/dist/api/src/data/cosmos-repository.js', import.meta.url));

let passed = 0;
const check = async (name, fn) => {
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
};

/** What is stored, by container, already in the order a query asks for. */
const rows = { listings: [], posts: [], users: [] };
/** Pages of rows handed out, by container, with the size each asked for. */
const pages = [];
/** How long each trip takes; TRIP_MS=90 shows what the feed waited for. */
const TRIP_MS = Number(process.env.TRIP_MS ?? 0);

const server = createServer(async (request, response) => {
  let body = '';
  for await (const chunk of request) body += chunk;
  if (TRIP_MS) await new Promise((resolve) => { setTimeout(resolve, TRIP_MS); });
  const send = (status, value, headers = {}) => {
    response.writeHead(status, { 'content-type': 'application/json', 'x-ms-request-charge': '1', ...headers });
    response.end(JSON.stringify(value));
  };
  const here = `http://127.0.0.1:${server.address().port}/`;
  const path = new URL(request.url, here).pathname;
  const name = /\/colls\/([^/]+)/.exec(path)?.[1];
  if (path === '/') {
    const place = [{ name: 'Here', databaseAccountEndpoint: here }];
    return send(200, { id: 'test', writableLocations: place, readableLocations: place, userConsistencyPolicy: { defaultConsistencyLevel: 'Session' } });
  }
  if (path.endsWith('/pkranges')) {
    return send(200, { PartitionKeyRanges: [{ id: '0', minInclusive: '', maxExclusive: 'FF' }], _count: 1 });
  }
  if (!path.endsWith('/docs') || request.method !== 'POST') return send(404, { code: 'NotFound', message: path });

  const { query, parameters = [] } = JSON.parse(body);
  const sorted = /ORDER BY/.test(query);
  if (request.headers['x-ms-cosmos-is-query-plan-request']) {
    const limit = parameters.find((entry) => entry.name === '@limit')?.value ?? null;
    return send(200, {
      partitionedQueryExecutionInfoVersion: 2,
      queryInfo: {
        distinctType: 'None', top: null, offset: limit === null ? null : 0, limit, aggregates: [], groupByExpressions: [], groupByAliasToAggregateType: {},
        orderBy: sorted ? ['Descending'] : [], orderByExpressions: sorted ? ['c.createdAt'] : [], rewrittenQuery: query, hasSelectValue: false,
      },
      queryRanges: [{ min: '', max: 'FF', isMinInclusive: true, isMaxInclusive: false }],
    });
  }
  // Sorted across partitions: Cosmos will not do it in one go, and sends the SDK for a plan.
  if (sorted && !request.headers['x-ms-documentdb-partitionkeyrangeid'] && !request.headers['x-ms-documentdb-partitionkey']) {
    return send(400, { code: 'BadRequest', message: 'Cross partition query only supports', additionalErrorInfo: '{}' });
  }
  // The feed's second question, for items bumped today: none.
  const found = /bumpSince/.test(query) ? [] : rows[name];
  const size = Number(request.headers['x-ms-max-item-count']) || 100;
  const from = Number(request.headers['x-ms-continuation'] ?? 0);
  const page = found.slice(from, from + size);
  if (found.length > 0) pages.push({ name, size });
  const planned = Boolean(request.headers['x-ms-documentdb-partitionkeyrangeid']);
  return send(200, {
    Documents: sorted && planned ? page.map((row) => ({ _rid: row.id, orderByItems: [{ item: row.createdAt }], payload: row })) : page,
    _count: page.length,
  }, from + size < found.length ? { 'x-ms-continuation': String(from + size) } : {});
});
await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });

const repository = new CosmosRepository({ endpoint: `http://127.0.0.1:${server.address().port}/`, key: 'a2V5', database: 'test' });
// Opened without init, which would go looking for every container.
repository.database = repository.client.database('test');

const at = (n) => new Date(Date.parse('2026-06-01T00:00:00Z') - n * 60_000).toISOString();
rows.listings = Array.from({ length: 100 }, (_, n) => ({ id: `l${n}`, sellerId: `s${n % 8}`, status: 'active', title: `Item ${n}`, createdAt: at(n), photos: [] }));
rows.posts = Array.from({ length: 800 }, (_, n) => ({ id: `p${n}`, channelId: `c${n % 8}`, createdAt: at(n) }));
rows.users = Array.from({ length: 60 }, (_, n) => ({ id: `u${n}`, createdAt: at(n) }));
const tripsFor = async (read) => {
  pages.length = 0;
  const from = performance.now();
  const answer = await read();
  if (TRIP_MS) console.log(`      ${pages.length} trips for rows, ${Math.round(performance.now() - from)} ms`);
  return { answer, trips: pages.length };
};

try {
  await check('a page of the feed is read in one trip, every item there and in order', async () => {
    const { answer, trips } = await tripsFor(() => repository.listListings({ sort: 'newest', limit: 100 }));
    assert.deepEqual(answer.map((row) => row.id), rows.listings.map((row) => row.id));
    assert.equal(trips, 1);
  });

  await check('so are the newest posts, which Discover and Social are built from', async () => {
    const { answer, trips } = await tripsFor(() => repository.listRecentPosts(800));
    assert.deepEqual(answer.map((row) => row.id), rows.posts.map((row) => row.id));
    assert.equal(trips, 1);
  });

  await check('more rows than one trip carries still all come', async () => {
    rows.listings = Array.from({ length: 2300 }, (_, n) => ({ ...rows.listings[0], id: `m${n}`, createdAt: at(n) }));
    const { answer, trips } = await tripsFor(() => repository.listListings({ sort: 'price_asc', limit: 5000 }));
    assert.equal(new Set(answer.map((row) => row.id)).size, 2300);
    assert.equal(trips, 3);
  });

  await check('a screen that asks for its own page size still gets it', async () => {
    await tripsFor(() => repository.pageUsers({ limit: 25 }));
    assert.ok(pages.some((page) => page.name === 'users' && page.size === 25), JSON.stringify(pages));
  });
} finally {
  server.close();
  server.closeAllConnections();
}

console.log(`\n${passed} query page checks passed`);
