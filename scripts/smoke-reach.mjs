/**
 * What a platform-wide check found wrong, kept from coming back: what search
 * engines are given to read, and a few places a screen and the server told
 * two different stories.
 */
import assert from 'node:assert/strict';
import { useFixtures } from './fixtures.mjs';
import { verifiedSignup } from './verified-signup.mjs';

process.env.FIGMARK_RATE_LIMITS = 'off';
await useFixtures();

const dist = new URL('../api/dist/', import.meta.url);
const fns = new URL('api/src/functions/', dist);
const { loginRoute, signupRoute } = await import(new URL('auth-routes.js', fns));
const O = await import(new URL('order-routes.js', fns));
const C = await import(new URL('catalog-routes.js', fns));
const F = await import(new URL('fulfilment-routes.js', fns));
const H = await import(new URL('shipping-routes.js', fns));
const { sitemapRoute } = await import(new URL('sitemap-routes.js', fns));
const { getRepository } = await import(new URL('api/src/data/index.js', dist));
const W = await import(new URL('want-routes.js', fns));
const S = await import(new URL('social-routes.js', fns));
const { hasArrived } = await import(new URL('shared/services.js', dist));
const repository = await getRepository();

const ctx = { error: (...a) => console.error(...a), log: () => {}, warn: () => {}, info: () => {} };
const req = ({ headers = {}, body, params = {} } = {}) => ({
  method: body === undefined ? 'GET' : 'POST', url: 'http://localhost/api/t', headers: new Headers(headers),
  query: new URLSearchParams(), params, json: async () => { if (body === undefined) throw new Error('no body'); return body; },
});
const call = (route, who, id, body) => route(req({ headers: who.headers, params: id ? { id } : {}, body }), ctx);
const good = async (answer) => {
  const { status, jsonBody } = await answer;
  assert.ok(status < 300, `${status} ${JSON.stringify(jsonBody)}`);
  return jsonBody;
};
let passed = 0;
const check = async (name, fn) => { await fn(); passed += 1; console.log(`  ok  ${name}`); };

const SHOT = 'data:image/png;base64,iVBORw0KGgo=';
const signIn = async (identifier) => {
  const { jsonBody } = await loginRoute(req({ body: { identifier, password: 'figmark123' } }), ctx);
  return { id: jsonBody.user.id, headers: { authorization: `Bearer ${jsonBody.token}` } };
};
const seller = await signIn('demo@figmark.in');

let people = 0;
const newBuyer = async () => {
  people += 1;
  const { jsonBody } = await verifiedSignup(signupRoute)(req({ body: {
    acceptTerms: true, displayName: `Reach ${people}`, email: `reach${people}@figmark.example`,
    phone: `+91900008${1000 + people}`, password: 'longenough1',
  } }), ctx);
  const buyer = { id: jsonBody.user.id, headers: { authorization: `Bearer ${jsonBody.token}` } };
  await repository.updateUser({
    ...(await repository.getUserById(buyer.id)),
    reversalDetails: { method: 'UPI', identifier: `reach${people}@upi`, accountName: 'Edge', updatedAt: new Date().toISOString() },
  });
  return buyer;
};
const listing = async (extra = {}) => (await good(call(C.createListingRoute, seller, null, {
  title: 'Edge item', priceMinor: 100_000, quantityAvailable: 20, sourcing: 'in_hand', category: 'Figures',
  deliveryEta: { minDays: 20, maxDays: 25 }, ...extra,
}))).listing;
const cart = async (buyer, item) => (await good(call(C.createOrderRoute, buyer, null, { listingId: item.id, quantity: 1 }))).order;
const claim = async (buyer, id, body = {}) => {
  // The shop is not paused for the many cancellations these checks need.
  await repository.updateUser({ ...(await repository.getUserById(seller.id)), cancelFlag: null });
  return call(O.claimPaymentRoute, buyer, id, { reference: 'UTR1', screenshot: SHOT, ...body });
};
const settle = (id, body = { accept: true }) => call(O.settleClaimRoute, seller, id, body);

await check('the sitemap lists what is on sale and its shops, and no private deal', async () => {
  const item = await listing({ title: 'In the sitemap' });
  const buyer = await newBuyer();
  const deal = await listing({ title: 'Between us', privateFor: buyer.id });
  const res = await sitemapRoute(req({ headers: { host: 'figmark.example', 'x-forwarded-proto': 'https' } }), ctx);
  assert.equal(res.status, 200);
  assert.match(res.headers['Content-Type'], /xml/);
  assert.ok(res.body.includes(`<loc>https://figmark.example/listing/${item.id}</loc>`));
  assert.ok(!res.body.includes(deal.id), 'a private deal stays private');
  const { sellerProfile } = await repository.getUserById(seller.id);
  assert.ok(res.body.includes(`<loc>https://figmark.example/${sellerProfile.username}</loc>`));
});

await check('a private deal cannot be shared: not on the wants board, not in a post, not bumped', async () => {
  const buyer = await newBuyer();
  const hunter = await newBuyer();
  const deal = await listing({ title: 'Between us two', privateFor: buyer.id });
  const { want } = await good(call(W.wantPostRoute, hunter, null, { title: 'Between us two figure', category: 'Figures' }));
  const answer = (listingId) => W.wantOfferRoute({
    ...req({ headers: seller.headers, params: { id: want.id }, body: { message: 'I have one of these here', listingId, storeId: seller.id } }),
    query: new URLSearchParams({ buyer: hunter.id }),
  }, ctx);
  const postsNaming = async (id) => (await repository.listPosts(seller.id, 500)).filter((post) => post.listingId === id);

  const refused = await answer(deal.id);
  assert.equal(refused.status, 409, JSON.stringify(refused.jsonBody));
  assert.equal(refused.jsonBody.error, 'private_deal');
  assert.equal((await postsNaming(deal.id)).length, 0, 'and nothing went to the feed');
  assert.equal((await call(C.bumpListingRoute, seller, deal.id, {})).jsonBody.error, 'private_deal');

  // An answer and its post saved before this was refused: neither shows the deal to anybody now.
  const open = await listing({ title: 'Anybody can buy' });
  await good(answer(open.id));
  const [offer] = await repository.listWantOffers(want.id);
  const read = async () => (await good(W.wantReadRoute({
    ...req({ params: { id: want.id } }), query: new URLSearchParams({ buyer: hunter.id }),
  }, ctx))).offers[0].listing;
  assert.equal((await read()).id, open.id, 'an ordinary item still shows');
  await repository.saveWantOffer({ ...offer, listingId: deal.id });
  assert.equal(await read(), null);
  const [post] = await postsNaming(open.id);
  await repository.mutatePost(seller.id, post.id, (saved) => ({ ...saved, listingId: deal.id }));
  const { posts } = await good(call(S.myPostsRoute, seller));
  assert.equal(posts.find((card) => card.post.id === post.id).listing, null);
});

await check('stock that is not a whole number of things is refused, not rounded', async () => {
  for (const quantityAvailable of [0, -3, 1.5, 'three']) {
    const res = await call(C.createListingRoute, seller, null, { title: 'Odd count', priceMinor: 10_000, category: 'Figures', quantityAvailable });
    assert.equal(res.status, 400, String(quantityAvailable));
    assert.match(res.jsonBody.message, /whole number/);
  }
  const item = await listing();
  for (const quantityAvailable of [-1, 2.5]) {
    assert.equal((await call(C.editListingRoute, seller, item.id, { quantityAvailable })).status, 400);
  }
  await good(call(C.editListingRoute, seller, item.id, { quantityAvailable: 0 }));
  assert.equal((await repository.getListing(item.id)).quantityAvailable, 0, 'none left is a real answer on an item already up');
});

await check("a buyer's unpaid checkout is not the seller's to open", async () => {
  const buyer = await newBuyer();
  const { id } = await cart(buyer, await listing());
  assert.equal((await call(F.orderTrackingRoute, seller, id)).status, 404);
  assert.equal((await call(F.orderTrackingRoute, buyer, id)).status, 200);
  await good(claim(buyer, id));
  assert.equal((await call(F.orderTrackingRoute, seller, id)).status, 200);
});

await check('while a dispatch can be undone the buyer is not told of it, and not offered an address change either', async () => {
  const buyer = await newBuyer();
  const { addresses } = await good(call(H.addressesRoute, buyer, null, {
    name: 'Reach Buyer', phone: '9000080001', line1: '12 Lake Road', locality: 'Powai', city: 'Mumbai', state: 'Maharashtra', pincode: '400076', label: 'Home',
  }));
  const { id } = await cart(buyer, await listing());
  await good(claim(buyer, id));
  await good(settle(id));
  assert.equal((await good(call(F.orderTrackingRoute, buyer, id))).addressLocked, false);
  await good(call(F.setCheckpointRoute, seller, id, { checkpoint: 'dispatched', on: true, awb: 'AWB-1', courier: 'Delhivery' }));
  const seen = await good(call(F.orderTrackingRoute, buyer, id));
  assert.ok(!seen.order.checkpoints?.dispatched, 'not told yet');
  assert.equal(seen.addressLocked, true);
  const refused = await call(H.orderShipToRoute, buyer, id, { addressId: addresses[0].id });
  assert.equal(refused.status, 409);
  assert.equal(refused.jsonBody.error, 'packing');
  assert.doesNotMatch(refused.jsonBody.message, /dispatch/i);
});

await check('an item sent on, or delivered, has arrived whatever was ticked before it', () => {
  const lot = { route: null, currentStep: 0, stage: 'sourcing' };
  const at = new Date().toISOString();
  assert.equal(hasArrived({ checkpoints: {}, currentStep: null }, lot), false);
  assert.equal(hasArrived({ checkpoints: { dispatched: at }, currentStep: null }, lot), true);
  assert.equal(hasArrived({ checkpoints: { delivered: at }, currentStep: null }, lot), true);
});

console.log(`\n${passed} checks passed`);
