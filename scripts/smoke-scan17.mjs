/**
 * Smoke test for the seventeenth scan's fixes: studios and forwarders with
 * thousands of requests and followers, open payment links and blocks, a
 * suspended store's followers, and how long a listing's words may be.
 * Run `npm run build:api && npm run build:fixtures` first.
 */
import assert from 'node:assert/strict';
import { C, fns, dist, repository, ctx, req, call, check, good, seller, newBuyer, changeUser } from './race-kit.mjs';

const at = (file) => import(new URL(file, fns));
const [SW, ST, T, billing, { feeMonthOf }] = await Promise.all([
  at('service-work-routes.js'), at('store-routes.js'), at('template-routes.js'),
  import(new URL('api/src/billing.js', dist)), import(new URL('shared/billing.js', dist)),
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
  if (code) assert.equal(got.jsonBody.error, code);
};

const own = 'usr_art_inkwell';
const key = `artist:${own}`;
const studio = { kind: 'artist', ownerId: own };
const owner = await repository.getUserById(own);
const member = await newBuyer();
await changeUser(own, {
  artistProfile: {
    ...owner.artistProfile,
    team: [...(owner.artistProfile.team ?? []), { userId: member.id, name: 'T', tag: 'T', rights: ['work', 'voice', 'team', 'store'], addedAt: new Date().toISOString() }],
  },
});
const feeTerms = await billing.termsFor(repository, 'artist', owner);
const saveRequest = (n, createdAt, more = {}) => repository.saveServiceWork({
  id: `req_s${n}`, type: 'request', storeId: key, kind: 'artist', ownerId: own, storeName: 'Ink', storeSlug: 'ink', number: `AR-${n}`,
  origin: 'form', feeTerms, subject: null, option: null, customerId: `usr_c${n}`, customerName: `C${n}`, customerHandle: null, fields: [], answers: {},
  title: `Job ${n}`, description: '', plan: null, addons: [], billing: 'quote', quoteMinor: 100_000, estimateMinor: 100_000, quoteNote: '',
  turnaroundDays: 3, status: 'delivered', assigneeId: null,
  payment: { amountMinor: 100_000, reference: 'x', screenshotUrl: null, claimedAt: createdAt, confirmedAt: createdAt, confirmedBy: own },
  tracking: null, review: null, history: [], createdAt, updatedAt: createdAt, ...more,
});
const minute = (n) => new Date(Date.now() - n * 60_000).toISOString();
const board = (before) => ok(to(SW.storeRequestsRoute, member, studio, undefined, before ? { before } : {}));

await check('a job still in hand stays on the dashboard however many finished after it', 1, async () => {
  await saveRequest('old', minute(20_000), { status: 'received', payment: null, assigneeId: member.id });
  for (let n = 0; n < 1_200; n += 1) await saveRequest(n, minute(n + 1), n === 1_199 ? { review: { stars: 4, text: '', at: minute(1) } } : {});
  const first = await board();
  const ids = first.requests.map((row) => row.request.id);
  assert.ok(ids.includes('req_sold'));
  assert.equal(ids.filter((id) => id.startsWith('req_s') && id !== 'req_sold').length <= 500, true);
  assert.equal(first.rest.delivered >= 700, true);
  assert.equal(first.rest.rated, 1);
  assert.equal(first.rest.stars, 4);
});

await check('the finished ones left out are read page by page, each once', 1, async () => {
  const seen = [];
  let answer = await board();
  const totalAtFirst = answer.requests.length + answer.rest.count;
  seen.push(...answer.requests.map((row) => row.request.id));
  while (answer.rest.next) {
    const { rest } = answer;
    answer = await board(rest.next);
    assert.equal(answer.requests.length + answer.rest.count, rest.count);
    seen.push(...answer.requests.map((row) => row.request.id));
  }
  assert.equal(seen.length, totalAtFirst);
  assert.equal(new Set(seen).size, seen.length);
  assert.ok(seen.includes('req_s1199'));
});

await check('a job given to somebody stays on their list past a hundred finished ones', 1, async () => {
  for (let n = 0; n < 120; n += 1) await saveRequest(n, minute(n + 1), { assigneeId: member.id });
  const { requests } = await ok(to(SW.assignedRequestsRoute, member, {}));
  assert.ok(requests.some((row) => row.request.id === 'req_sold'));
  assert.equal(requests.length, 101);
});

await check('fees count every job, and none is taken back past five thousand', 1, async () => {
  for (let n = 1_200; n < 4_990; n += 1) await saveRequest(n, minute(n + 1));
  const before = await billing.statementFor(repository, await repository.getUserById(own));
  for (let n = 4_990; n < 5_600; n += 1) await saveRequest(n, new Date().toISOString());
  const after = await billing.statementFor(repository, await repository.getUserById(own));
  assert.equal(after.lines.length - before.lines.length, 610);
  assert.equal(after.lines.filter((line) => line.feeMinor < 0).length, 0);
  assert.equal(after.owedMinor - before.owedMinor, 610 * (before.owedMinor / before.lines.length));
});

await check('fees taken back by the old limit are owed again, once', 1, async () => {
  // As the old limit left it: a job of an earlier month marked called off, though it stands.
  const id = 'fee-book-' + own;
  await saveRequest('back', new Date(Date.now() - 70 * 86_400_000).toISOString());
  const right = await billing.statementFor(repository, await repository.getUserById(own));
  const month = feeMonthOf(new Date().toISOString());
  let marked = 0;
  for (let part = 1; part < 50; part += 1) {
    const name = part === 1 ? id : `${id}.${part}`;
    if (!await repository.getSiteContent(name)) break;
    await repository.mutateSiteContent(name, (current) => {
      const entry = current.data.entries['r:req_sback'];
      if (!entry) return current;
      marked += 1;
      return { ...current, data: { ...current.data, entries: { ...current.data.entries, 'r:req_sback': { ...entry, reversedIn: month, reversedAt: new Date().toISOString() } } } };
    });
  }
  assert.equal(marked, 1);
  const healed = await billing.statementFor(repository, await repository.getUserById(own));
  assert.equal(healed.owedMinor, right.owedMinor);
});

await check('an announcement reaches every follower', 1, async () => {
  for (let n = 0; n < 700; n += 1) {
    const when = minute(n);
    await repository.saveServiceWork({ id: `follow_usr_f${n}`, type: 'follow', storeId: key, userId: `usr_f${n}`, createdAt: when, updatedAt: when });
  }
  await ok(to(SW.channelPostRoute, member, studio, { body: 'Books open on Monday', asCompany: true, announcement: true }));
  const told = await Promise.all(Array.from({ length: 700 }, (_, n) => repository.listNotifications(`usr_f${n}`, 5)));
  assert.equal(told.filter((rows) => rows.length === 1).length, 700);
});

await check('somebody blocked cannot open or take an open payment link; anybody else can', 1, async () => {
  const { request } = await ok(to(SW.paymentLinkRoute, member, studio, { title: 'Repaint', amountMinor: 200_000 }));
  const link = { ...studio, id: request.id };
  const [blocked, blocker, other] = [await newBuyer(), await newBuyer(), await newBuyer()];
  await changeUser(own, { messageBlocks: [blocked.id] });
  await changeUser(blocker.id, { messageBlocks: [own] });
  for (const who of [blocked, blocker]) {
    await refused(to(SW.requestRoute, who, link), 403, 'blocked');
    await refused(to(SW.requestActRoute, who, link, { action: 'accept' }), 403, 'blocked');
  }
  await changeUser(own, { suspended: true });
  await refused(to(SW.requestActRoute, other, link, { action: 'accept' }), 404);
  await changeUser(own, { suspended: false });
  await ok(to(SW.requestActRoute, other, link, { action: 'accept' }));
  assert.equal((await repository.getServiceWork(key, request.id)).customerId, other.id);
  // Blocked after becoming the customer, they still see and finish what they agreed to.
  await changeUser(own, { messageBlocks: [other.id] });
  await ok(to(SW.requestRoute, other, link));
  await changeUser(own, { messageBlocks: [] });
});

await check('a suspended store takes no new followers, and lets go of the ones it has', 1, async () => {
  const [fan, late] = [await newBuyer(), await newBuyer()];
  await ok(to(SW.followStoreRoute, fan, studio, { follow: true }));
  await changeUser(own, { suspended: true });
  await refused(to(SW.followStoreRoute, late, studio, { follow: true }), 404);
  assert.equal((await ok(to(SW.followStoreRoute, fan, studio, { follow: false }))).following, false);
  await changeUser(own, { suspended: false });
});

const item = (more) => ({
  title: 'Figure', priceMinor: 100_000, quantityAvailable: 5, sourcing: 'in_hand', category: 'Figures', deliveryEta: { minDays: 20, maxDays: 25 }, ...more,
});
const list = (more) => call(C.createListingRoute, seller, null, item(more));

await check('a listing keeps its words to a length; one longer from before can still be edited', 1, async () => {
  await refused(list({ title: 'W'.repeat(161) }), 400, 'invalid_listing');
  await refused(list({ description: 'w'.repeat(5_001) }), 400, 'invalid_listing');
  const { listing } = (await good(list({ title: 'W'.repeat(160), description: 'w'.repeat(5_000) })));
  await refused(call(C.editListingRoute, seller, listing.id, { title: 'X'.repeat(161) }), 400, 'invalid_listing');
  const long = 'L'.repeat(300);
  await repository.changeListing(listing.id, listing.sellerId, (current) => ({ ...current, title: long }));
  await good(call(C.editListingRoute, seller, listing.id, { title: long, priceMinor: 120_000 }));
});

await check('quick fills have a length and a number; a before-lot ladder is cut to size', 1, async () => {
  const save = (body) => to(T.saveTemplateRoute, seller, {}, body);
  await refused(save({ name: 'N'.repeat(81) }), 400, 'invalid_template');
  await refused(save({ name: 'Ok', description: 'd'.repeat(5_001) }), 400, 'invalid_template');
  const { template } = await ok(save({ name: 'Steps', preLotName: 'P'.repeat(500), preLotSteps: [{ name: 'a'.repeat(900), description: 'b'.repeat(900) }, { name: 'Second' }] }));
  assert.equal(template.preLotRoute.name.length, 80);
  assert.equal(template.preLotRoute.steps[0].name.length, 120);
  assert.equal(template.preLotRoute.steps[0].description.length, 500);
  let last = await save({ name: 'One more' });
  for (let n = 0; n < 120 && last.status === 201; n += 1) last = await save({ name: `Q${n}` });
  await refused(Promise.resolve(last), 409, 'too_many');
  assert.equal((await repository.listTemplates(seller.id)).length, 100);
  // Full, the ones there are still edited.
  await ok(save({ id: template.id, name: 'Steps again' }));
});

console.log('\nscan 17: all passed');
process.exit(0);
