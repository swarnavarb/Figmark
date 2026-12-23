/**
 * What an order may count toward, and who may close it.
 *
 * - A buyer's unchecked "I paid" holds the stock but is not a sale: no sales
 *   count, takings, honours or trust are built from it until the shop confirms.
 * - A shop cannot call an order off once it is dispatched.
 * - The shop's own "Delivered" does not close a direct order: the buyer's
 *   "I received it" does (or the auto-release window passing), and only then
 *   do reviews open.
 * - Trusted needs a record, not one review; and Buy needs payment details.
 *
 * Run `npm run build:api` first.
 */
import assert from 'node:assert/strict';

const orders = await import(new URL('../api/dist/shared/orders.js', import.meta.url));
const { hasPaymentDetails } = await import(new URL('../api/dist/shared/payments.js', import.meta.url));
const { storeStickers } = await import(new URL('../api/dist/shared/storefront.js', import.meta.url));
const { actionsFor, awaitingBuyerConfirm, awaitingPaymentCheck, claimDeniedUnpaid, countsAsSale, unitsAwaitingCheck } = orders;

let passed = 0;
const check = (name, fn) => {
  fn();
  passed += 1;
  console.log(`  ok  ${name}`);
};

const at = '2026-12-01T10:00:00.000Z';
const base = {
  buyerId: 'b', sellerId: 's', placedAt: at, status: 'pending_payment', paymentStatus: 'unpaid',
  hold: { state: 'none' }, completedAt: null, protection: null, accepted: false, payments: [], credits: [],
  unitPriceMinor: 18_000, quantity: 1,
};
const claimed = { ...base, paymentStatus: 'claimed', paymentClaim: { claimedAt: at, decision: null } };
const confirmed = { ...base, status: 'confirmed', paymentStatus: 'paid', accepted: true };

check('an unchecked "I paid" is not a sale yet', () => {
  assert.equal(awaitingPaymentCheck(claimed), true);
  assert.equal(countsAsSale(claimed), false);
});
check('it counts the moment the shop confirms the money arrived', () => {
  assert.equal(awaitingPaymentCheck(confirmed), false);
  assert.equal(countsAsSale(confirmed), true);
});
check('a further instalment claimed on an accepted order does not un-count it', () => {
  assert.equal(countsAsSale({ ...confirmed, paymentStatus: 'claimed' }), true);
});
check('a listing held only by unchecked claims is reserved, not sold out', () => {
  const held = unitsAwaitingCheck([
    { ...claimed, listingId: 'l1' }, { ...claimed, listingId: 'l1', quantity: 2 }, { ...confirmed, listingId: 'l2' },
  ]);
  assert.equal(held.get('l1'), 3);
  assert.equal(held.has('l2'), false);
});
check('a called-off order never counts', () => {
  assert.equal(countsAsSale({ ...confirmed, status: 'cancelled' }), false);
});

check('the shop can cancel before dispatch', () => {
  assert.ok(actionsFor(confirmed, 's').includes('cancel'));
});
check('but not once it is dispatched, shipped or delivered', () => {
  assert.ok(!actionsFor({ ...confirmed, status: 'in_fulfilment', checkpoints: { dispatched: at } }, 's').includes('cancel'));
  assert.ok(!actionsFor({ ...confirmed, status: 'shipped' }, 's').includes('cancel'));
  assert.ok(!actionsFor({ ...confirmed, status: 'delivered' }, 's').includes('cancel'));
});

const sellerDelivered = { ...confirmed, status: 'delivered', completedAt: at, checkpoints: { delivered: at } };
check('the shop marking it delivered leaves it waiting on the buyer, with no reviews yet', () => {
  assert.equal(awaitingBuyerConfirm(sellerDelivered), true);
  assert.ok(actionsFor(sellerDelivered, 'b').includes('confirm'));
  assert.ok(!actionsFor(sellerDelivered, 'b').includes('review'));
  assert.ok(!actionsFor(sellerDelivered, 's').includes('review'));
});
check('the buyer confirming closes it and opens reviews', () => {
  const received = { ...sellerDelivered, receivedAt: at, trustCountedAt: at };
  assert.equal(awaitingBuyerConfirm(received), false);
  assert.ok(actionsFor(received, 'b').includes('review'));
});
check('so does the window passing with no word (counted by the clock)', () => {
  assert.equal(awaitingBuyerConfirm({ ...sellerDelivered, trustCountedAt: at }), false);
});

const facts = (trust, completedSales) => ({
  completedSales, affiliateSales: 0, affiliateItems: 0, posts: 0, followers: 0, likes: 0, ratingAverage: null,
  ratingCount: 0, stars: null, tradeGoodReviews: 0, listings: 0, soldOut: 0, trust, preOrders: 0, disputesLost: 0,
  penaltyXp: 0, ageDays: 1,
});
const trusted = (f) => storeStickers(f).find((sticker) => sticker.id === 's-trust').earned;
check('Trusted needs a record: one 4-star review on a new shop does not earn it', () => {
  assert.equal(trusted(facts(80, 0)), false);
  assert.equal(trusted(facts(80, 1)), false);
  assert.equal(trusted(facts(80, 5)), true);
});

check('payment details: a UPI id, a QR code, or an account with its IFSC', () => {
  assert.equal(hasPaymentDetails(null), false);
  assert.equal(hasPaymentDetails({ upiId: '  ' }), false);
  assert.equal(hasPaymentDetails({ upiId: 'a@upi' }), true);
  assert.equal(hasPaymentDetails({ qrUrl: '/q.png' }), true);
  assert.equal(hasPaymentDetails({ accountNumber: '123' }), false);
  assert.equal(hasPaymentDetails({ accountNumber: '123', ifsc: 'HDFC0001' }), true);
});

const denied = { ...base, paymentClaim: { claimedAt: at, decision: 'denied' } };
check('a denied "I paid" with nothing paid still holds the item, and is still not a sale', () => {
  assert.equal(claimDeniedUnpaid(denied), true);
  assert.equal(awaitingPaymentCheck(denied), true);
  assert.equal(countsAsSale(denied), false);
});
check('so the shop may put it back on sale instead of waiting on it', () => {
  assert.ok(actionsFor(denied, 's').includes('reject'));
  assert.ok(!actionsFor(claimed, 's').includes('reject'));
});

const { banScopesFor, isBanned, isFullBan, BAN_SCOPES } = await import(new URL('../api/dist/shared/shop-bans.js', import.meta.url));
check('a shop ban is by scope: full is all of them, partial is some', () => {
  const shop = { shopBans: [{ userId: 'x', scopes: ['buy'], at }, { userId: 'y', scopes: [...BAN_SCOPES], at }] };
  assert.deepEqual(banScopesFor(shop, 'x'), ['buy']);
  assert.equal(isBanned(shop, 'x', 'buy'), true);
  assert.equal(isBanned(shop, 'x', 'message'), false);
  assert.equal(isFullBan(banScopesFor(shop, 'y')), true);
  assert.equal(isFullBan(banScopesFor(shop, 'x')), false);
  assert.deepEqual(banScopesFor(shop, 'z'), []);
});

const { countBehaviour, DEFAULT_BEHAVIOUR, needsReview } = await import(new URL('../api/dist/shared/behaviour.js', import.meta.url));
check('a seller denying payments counts different buyers, and a denial paid after does not count', () => {
  const now = Date.parse('2026-12-10T00:00:00Z');
  const recent = '2026-12-05T00:00:00Z';
  const sale = (id, buyerId, paidMinor = 0) => ({ id, buyerId, status: 'pending_payment', claimsDeniedAt: [recent], paidMinor });
  const counts = countBehaviour({
    purchases: [], entries: [],
    sales: [sale('o1', 'a'), sale('o2', 'a'), sale('o3', 'b'), sale('o4', 'c', 9_000)],
  }, DEFAULT_BEHAVIOUR, now);
  assert.equal(counts.denied_payments, 2, 'a and b; c paid in the end');
});
check('an appeal puts a person back in front of the operators', () => {
  assert.equal(needsReview({ warnings: [], checkedAt: at }), false);
  assert.equal(needsReview({ warnings: [], checkedAt: at, appeal: { text: 'I did pay', at } }), true);
});

console.log(`\n${passed} order-standing checks passed`);
