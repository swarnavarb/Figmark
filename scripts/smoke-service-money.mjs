/**
 * Smoke test for money and races at Community Service stores: part payments,
 * store credit on a refused payment, artworks reserved and never paid for,
 * two people acting at once, blocked customers, and who can open a payment
 * screenshot. Run `npm run build:api && npm run build:fixtures` first.
 */
import assert from 'node:assert/strict';
import { useFixtures } from './fixtures.mjs';

process.env.FIGMARK_RATE_LIMITS = 'off';
await useFixtures();
const dist = new URL('../api/dist/', import.meta.url);
const fns = new URL('api/src/functions/', dist);
const { loginRoute, signupRoute } = await import(new URL('auth-routes.js', fns));
const W = await import(new URL('service-work-routes.js', fns));
const { blockRoute } = await import(new URL('message-routes.js', fns));
const { proofRoute } = await import(new URL('proof-routes.js', fns));
const { getRepository } = await import(new URL('api/src/data/index.js', dist));
const { getPhotoStore } = await import(new URL('api/src/storage/index.js', dist));
const { creditStoreId } = await import(new URL('shared/billing.js', dist));
const repository = await getRepository();
const photos = await getPhotoStore();

const ctx = { error: () => {}, log: () => {}, warn: () => {}, info: () => {} };
const req = (headers, params = {}, body) => ({
  method: body === undefined ? 'GET' : 'POST', url: 'http://localhost/api/t', headers: new Headers(headers),
  query: new URLSearchParams(), params, json: async () => { if (body === undefined) throw new Error('no body'); return body; },
});
const signIn = async (identifier) => {
  const { jsonBody } = await loginRoute(req({}, {}, { identifier, password: 'figmark123' }), ctx);
  return { headers: { authorization: `Bearer ${jsonBody.token}` }, id: jsonBody.user.id };
};
let passed = 0;
const check = async (name, fn) => { await fn(); passed += 1; console.log(`  ok  ${name}`); };
const shot = async (by) => (await photos.upload(new Uint8Array(Buffer.from('PNG')), 'image/png', by)).url;

const seller = await signIn('demo@figmark.in');
const buyer = await signIn('meera@figmark.in');
const buyerName = (await repository.getUserById(buyer.id)).username;
const piece = (id) => ({ id, url: `/api/photos/${id}.jpg`, title: `Painting ${id}`, caption: '', availability: 'ready', priceMinor: 5_00_000, heldFor: null, soldAt: null });
await repository.updateUser({
  ...(await repository.getUserById(seller.id)),
  artistProfile: {
    status: 'approved', companyName: 'Arjun Studio', directorySlug: 'arjun-studio', username: 'arjunstudio', handle: 'arjunstudio',
    listed: true, acceptingWork: true, payment: { upiId: 'a@upi' }, team: [], portfolio: [piece('p1'), piece('p2')], services: [], offerings: [],
  },
});
const at = (id) => ({ kind: 'artist', ownerId: seller.id, id });
const act = (who, id, body) => W.requestActRoute(req(who.headers, at(id), body), ctx);
const link = (body) => W.paymentLinkRoute(req(seller.headers, { kind: 'artist', ownerId: seller.id }, body), ctx);
const stored = (id) => repository.getServiceWork(`artist:${seller.id}`, id);
const address = { name: 'Meera', phone: '9876543210', line: '1 MG Road, Camp', city: 'Pune', state: 'Maharashtra', pincode: '411001' };
const credit = async () => (await repository.getUserById(buyer.id)).storeCredits[0].spentMinor;
const giveCredit = async (amountMinor) => repository.updateUser({
  ...(await repository.getUserById(buyer.id)),
  storeCredits: [{ id: 'c1', storeId: creditStoreId('artist', seller.id), kind: 'artist', storeName: 'x', amountMinor, spentMinor: 0, spends: [], createdAt: new Date().toISOString(), expiresAt: null }],
});
const holderOf = async (id) => (await repository.getUserById(seller.id)).artistProfile.portfolio.find((row) => row.id === id);

await check('a refused payment costs no store credit', async () => {
  await giveCredit(30_000);
  const { jsonBody: { request } } = await link({ title: 'Commission', amountMinor: 1_00_000, customer: buyerName });
  await act(buyer, request.id, { action: 'accept' });
  const bad = await act(buyer, request.id, { action: 'pay', address, screenshotUrl: 'https://evil.example/x.jpg' });
  assert.equal(bad.jsonBody.error, 'bad_photo');
  const none = await act(buyer, request.id, { action: 'pay', address });
  assert.equal(none.jsonBody.error, 'no_screenshot');
  assert.equal(await credit(), 0);
});

await check('part of the price is part of the price: never "paid" for a rupee', async () => {
  const { jsonBody: { request: { id } } } = await link({ title: 'Diorama', amountMinor: 1_00_000, customer: buyerName });
  await act(buyer, id, { action: 'accept', address });
  const pay = async (amountMinor) => act(buyer, id, { action: 'pay', address, amountMinor, useCredit: false, screenshotUrl: await shot(buyer.id) });
  assert.equal((await pay(100)).jsonBody.error, 'too_little');
  assert.equal((await pay(40_000)).status, 200);
  const first = await act(seller, id, { action: 'confirm_payment' });
  assert.equal(first.jsonBody.request.status, 'accepted', 'work does not start on part of the money');
  assert.equal(first.jsonBody.left, 60_000);
  assert.equal((await act(buyer, id, { action: 'cancel' })).status, 409, 'money is in, so this is no longer a plain cancel');
  assert.equal((await pay(9_99_999)).jsonBody.request.payment.amountMinor, 60_000, 'never more than is left');
  const done = await act(seller, id, { action: 'confirm_payment' });
  assert.equal(done.jsonBody.request.status, 'paid');
  assert.equal(done.jsonBody.left, 0);
});

await check('turning down a second payment gives back only that one’s credit', async () => {
  await giveCredit(50_000);
  const { jsonBody: { request: { id } } } = await link({ title: 'Repaint', amountMinor: 1_00_000, customer: buyerName });
  await act(buyer, id, { action: 'accept', address });
  await act(buyer, id, { action: 'pay', address, amountMinor: 20_000 });
  assert.equal(await credit(), 20_000, 'credit covered it all, so no screenshot was needed');
  await act(seller, id, { action: 'confirm_payment' });
  await act(buyer, id, { action: 'pay', address, screenshotUrl: await shot(buyer.id) });
  assert.equal(await credit(), 50_000);
  await act(seller, id, { action: 'reject_payment', reason: 'Not here' });
  assert.equal(await credit(), 20_000);
});

await check('a price changed while the customer was reading is not agreed to', async () => {
  const { jsonBody: { request: { id } } } = await link({ title: 'Base', amountMinor: 1_00_000, customer: buyerName });
  assert.equal((await act(buyer, id, { action: 'accept', seenMinor: 90_000 })).jsonBody.error, 'price_changed');
  assert.equal((await act(buyer, id, { action: 'accept', seenMinor: 1_00_000 })).status, 200);
});

await check('two copies of one request cannot overwrite each other', async () => {
  const { jsonBody: { request: { id } } } = await link({ title: 'Race', amountMinor: 20_000, customer: buyerName });
  const [mine, theirs] = await Promise.all([stored(id), stored(id)]);
  await repository.saveServiceWork({ ...mine, title: 'first' });
  await assert.rejects(repository.saveServiceWork({ ...theirs, title: 'second' }), { name: 'StaleWriteError' });
  assert.equal((await stored(id)).title, 'first');
});

await check('an unverified account cannot reserve an artwork; an unpaid one goes back on sale', async () => {
  const fresh = await signupRoute(req({}, {}, { email: 'n1@example.com', password: 'zebra-Lamp-4471', displayName: 'Nisha N', username: 'nisha_n1', acceptTerms: true, phone: '9812345670' }), ctx);
  const refused = await W.buyPieceRoute(req({ authorization: `Bearer ${fresh.jsonBody.token}` }, { ownerId: seller.id, pieceId: 'p1' }, {}), ctx);
  assert.equal(refused.status, 403);
  const bought = await W.buyPieceRoute(req(buyer.headers, { ownerId: seller.id, pieceId: 'p1' }, {}), ctx);
  assert.equal(bought.status, 201, JSON.stringify(bought.jsonBody));
  const { id, holdUntil } = bought.jsonBody.request;
  assert.ok(holdUntil > new Date().toISOString());
  assert.equal(await W.sweepLapsedPieces(repository), 0, 'still in its time');
  await repository.saveServiceWork({ ...(await stored(id)), holdUntil: '2020-01-01T00:00:00.000Z' });
  assert.equal(await W.sweepLapsedPieces(repository), 1);
  assert.equal((await stored(id)).status, 'cancelled');
  assert.equal((await holderOf('p1')).heldFor ?? null, null);
  assert.equal(await W.sweepLapsedPieces(repository), 0, 'once');
});

await check('a claimed payment stops the clock on a reserved artwork', async () => {
  const { jsonBody: { request: { id } } } = await W.buyPieceRoute(req(buyer.headers, { ownerId: seller.id, pieceId: 'p2' }, {}), ctx);
  await act(buyer, id, { action: 'pay', address, useCredit: false, screenshotUrl: await shot(buyer.id) });
  await repository.saveServiceWork({ ...(await stored(id)), holdUntil: '2020-01-01T00:00:00.000Z' });
  assert.equal(await W.sweepLapsedPieces(repository), 0);
  await act(seller, id, { action: 'confirm_payment' });
  assert.ok((await holderOf('p2')).soldAt);
});

await check('a payment screenshot opens for its two sides and nobody else', async () => {
  const { jsonBody: { request: { id } } } = await link({ title: 'Proof', amountMinor: 20_000, customer: buyerName });
  await act(buyer, id, { action: 'accept', address });
  const url = await shot(buyer.id);
  await act(buyer, id, { action: 'pay', address, useCredit: false, screenshotUrl: url });
  const kept = (await stored(id)).payment.screenshotUrl;
  assert.match(kept, /^\/api\/proofs\//);
  assert.equal(await photos.read(url.split('/').pop()), null, 'the public copy is gone');
  const name = kept.split('/').pop();
  const open = (headers) => proofRoute(req(headers, { name }), ctx);
  assert.equal((await open(buyer.headers)).status, 200);
  assert.equal((await open(seller.headers)).status, 200);
  assert.equal((await open((await signIn('nisha_n1').catch(() => ({ headers: {} }))).headers)).status, 401);
  const other = await signupRoute(req({}, {}, { email: 'n2@example.com', password: 'zebra-Lamp-4471', displayName: 'Omi N', username: 'omi_n2', acceptTerms: true, phone: '9812345671' }), ctx);
  assert.equal((await open({ authorization: `Bearer ${other.jsonBody.token}` })).status, 404);
});

await check('somebody who blocked the store gets no links from it', async () => {
  assert.equal((await blockRoute(req(buyer.headers, { handle: 'arjunstudio' }, { block: true }), ctx)).status, 200);
  const before = (await repository.listNotifications(buyer.id)).length;
  assert.equal((await link({ title: 'Buy now', amountMinor: 1_00_000, customer: buyerName })).status, 403);
  assert.equal((await repository.listNotifications(buyer.id)).length, before);
});

console.log(`\n${passed} checks passed`);
