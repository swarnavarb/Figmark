/**
 * What the race checks share: a shop, buyers, orders, and a way to send
 * several requests at the same moment to a store that behaves like the real
 * one (race-store.mjs).
 */
import assert from 'node:assert/strict';
import { useFixtures } from './fixtures.mjs';
import { behaveLikeCosmos, separateOrderLists } from './race-store.mjs';
import { verifiedSignup } from './verified-signup.mjs';

process.env.FIGMARK_UNDO_WINDOW_MS = '0';
process.env.FIGMARK_RATE_LIMITS = 'off';
await useFixtures();

const dist = new URL('../api/dist/', import.meta.url);
const fns = new URL('api/src/functions/', dist);
const { loginRoute, signupRoute } = await import(new URL('auth-routes.js', fns));
const O = await import(new URL('order-routes.js', fns));
const C = await import(new URL('catalog-routes.js', fns));
const P = await import(new URL('profile-routes.js', fns));
const R = await import(new URL('report-routes.js', fns));
const { getRepository } = await import(new URL('api/src/data/index.js', dist));
const { StaleWriteError } = await import(new URL('api/src/data/concurrency.js', dist));
const readOrdersWith = await separateOrderLists(dist);
const repository = await getRepository();
await behaveLikeCosmos(repository, dist);
readOrdersWith((id) => repository.getOrder(id));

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
/** All at once. No answer may be a crash. */
const together = async (...calls) => {
  const answers = await Promise.all(calls);
  for (const { status, jsonBody } of answers) assert.ok(status < 500, `${status} ${JSON.stringify(jsonBody)}`);
  return answers.map(({ status }) => status);
};
const wins = (statuses) => statuses.filter((status) => status < 300).length;
export let passed = 0;
/** Several rounds: which of the two gets there first is not the same each time. */
const check = async (name, rounds, fn) => {
  // Called without its rounds, it would say "ok" having run nothing.
  assert.ok(Number.isInteger(rounds) && rounds > 0 && typeof fn === 'function', `check(name, rounds, fn): "${name}" says how many rounds`);
  for (let round = 0; round < rounds; round += 1) await fn(round);
  passed += 1;
  console.log(`  ok  ${name}`);
};
/** The store's own method: orders are read through a view (lot-view.ts), which would hand back a wrapper of whatever replaces it. */
const storesOwn = (name) => Object.getOwnPropertyDescriptor(repository, name).value;
const later = (ms, fn) => new Promise((resolve) => { setTimeout(resolve, ms); }).then(fn);

const SHOT = 'data:image/png;base64,iVBORw0KGgo=';
const PROOF = '/api/photos/cccccccc-cccc-4ccc-8ccc-cccccccccccc.jpg';
const TEXT = 'Lovely figure, arrived safe and well packed.';
const now = () => new Date().toISOString();
const signIn = async (identifier) => {
  const { jsonBody } = await loginRoute(req({ body: { identifier, password: 'figmark123' } }), ctx);
  return { id: jsonBody.user.id, headers: { authorization: `Bearer ${jsonBody.token}` } };
};
const seller = await signIn('demo@figmark.in');
let people = 0;
const newBuyer = async () => {
  people += 1;
  const { jsonBody } = await verifiedSignup(signupRoute)(req({ body: {
    acceptTerms: true, displayName: `Racer ${people}`, email: `racer${people}@figmark.example`,
    phone: `+91900008${1000 + people}`, password: 'longenough1',
  } }), ctx);
  const buyer = { id: jsonBody.user.id, headers: { authorization: `Bearer ${jsonBody.token}` } };
  await changeUser(buyer.id, { reversalDetails: { method: 'UPI', identifier: `racer${people}@upi`, accountName: 'Racer', updatedAt: now() } });
  return buyer;
};
const order = (id) => repository.getOrder(id);
const changeOrder = async (id, change) => repository.updateOrder({ ...(await order(id)), ...change });
const changeUser = async (id, change) => repository.updateUser({ ...(await repository.getUserById(id)), ...change });
const wallet = async (buyer) => (await repository.getUserById(buyer.id)).storeCredits ?? [];
const listing = async (extra = {}) => (await good(call(C.createListingRoute, seller, null, {
  title: 'Race item', priceMinor: 100_000, quantityAvailable: 20, sourcing: 'in_hand', category: 'Figures',
  deliveryEta: { minDays: 20, maxDays: 25 }, ...extra,
}))).listing;
const cart = async (buyer, item) => (await good(call(C.createOrderRoute, buyer, null, { listingId: item.id, quantity: 1 }))).order.id;
const claim = async (buyer, id, body = {}) => {
  await changeUser(seller.id, { cancelFlag: null });
  return call(O.claimPaymentRoute, buyer, id, { reference: 'UTR1', screenshot: SHOT, ...body });
};
const settle = (id, body = { accept: true }) => call(O.settleClaimRoute, seller, id, body);
const cancel = (id) => call(O.cancelOrderRoute, seller, id, { reason: 'Out of stock', restock: true });
const paidOrder = async (buyer, item, body) => {
  const id = await cart(buyer, item);
  await good(claim(buyer, id, body));
  await good(settle(id));
  return id;
};
const delivered = async (buyer) => {
  const id = await paidOrder(buyer, await listing());
  await changeOrder(id, { status: 'delivered', completedAt: now(), receivedAt: now() });
  return id;
};
const won = (amountMinor) => ({
  id: 'won1', storeId: seller.id, kind: 'manual', storeName: 'Shop', amountMinor, spentMinor: 0, spends: [], createdAt: now(), expiresAt: null,
});
const extra = (id, amountMinor, more = {}) => ({
  id: `crd_${id}`, createdAt: now(), amountMinor, batchId: null, refundedMinor: 0, refundedAt: null, refundedBy: null,
  status: 'open', origin: 'overpaid', ...more,
});
const paidOn = async (id) => ((await order(id)).payments ?? []).reduce((sum, payment) => sum + payment.amountMinor, 0);
const owedBack = async (id) => ((await order(id)).credits ?? []).filter((credit) => credit.origin === 'cancelled').reduce((sum, credit) => sum + credit.amountMinor, 0);

export {
  O, C, P, R, fns, dist, repository, StaleWriteError, ctx, req, call, good, together, wins, check, later, storesOwn, signIn, seller, newBuyer,
  order, changeOrder, changeUser, wallet, listing, cart, claim, settle, cancel, paidOrder, delivered, won, extra, paidOn, owedBack, PROOF, SHOT, TEXT, now,
};
