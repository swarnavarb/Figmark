/**
 * Small guards on the buying flow, checked on the shared rules themselves.
 *
 * - A dispute about an order as a whole waits a few days after the money is
 *   sent, so the seller has a chance to act; a payment they turned down, a
 *   dispatch, or the days passing opens it.
 * - An address form reports every problem at once, and a PIN code names its state.
 * - A UPI ID has to read as one a UPI app issues.
 *
 * Run `npm run build:api` first.
 */
import assert from 'node:assert/strict';

const { disputeOpensAt, SELLER_ACT_DAYS } = await import(new URL('../api/dist/shared/orders.js', import.meta.url));
const { addressProblems, cleanAddress, stateForPin } = await import(new URL('../api/dist/shared/shipping.js', import.meta.url));
const { upiProblem } = await import(new URL('../api/dist/shared/payments.js', import.meta.url));

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`  ok  ${name}`); };
const DAY = 86_400_000;
const now = new Date('2026-12-14T12:00:00Z');
const ago = (days) => new Date(now.getTime() - days * DAY).toISOString();

check('a dispute waits for the seller right after paying', () => {
  const order = { status: 'pending_payment', placedAt: ago(0), payments: [{ kind: 'full', at: ago(0) }], paymentClaim: null };
  const opens = disputeOpensAt(order, now);
  assert.ok(opens, 'too early to dispute');
  assert.equal(Date.parse(opens), now.getTime() + SELLER_ACT_DAYS * DAY);
});

check('the wait ends once the days pass, a claim is turned down, or it ships', () => {
  assert.equal(disputeOpensAt({ status: 'pending_payment', placedAt: ago(SELLER_ACT_DAYS + 1), payments: [] }, now), null);
  assert.equal(disputeOpensAt({ status: 'pending_payment', placedAt: ago(0), paymentClaim: { claimedAt: ago(0), decision: 'denied' } }, now), null);
  assert.equal(disputeOpensAt({ status: 'confirmed', placedAt: ago(0), checkpoints: { dispatched: ago(0) } }, now), null);
  assert.equal(disputeOpensAt({ status: 'shipped', placedAt: ago(0) }, now), null);
});

check('an address shows every problem together', () => {
  const problems = addressProblems({ name: '', phone: '12', line1: '', locality: '', city: '', pincode: '1', state: '' });
  assert.deepEqual(Object.keys(problems).sort(), ['city', 'line1', 'locality', 'name', 'phone', 'pincode', 'state'].sort());
});

check('a PIN code names its state, and a mismatch is caught', () => {
  assert.equal(stateForPin('560001'), 'Karnataka');
  assert.equal(stateForPin('110001'), 'Delhi');
  assert.equal(stateForPin('403001'), 'Goa');
  assert.equal(stateForPin('160017'), 'Chandigarh');
  assert.equal(stateForPin('12'), null);
  const good = { name: 'A', phone: '9876543210', line1: '1 Road', locality: 'Area', city: 'Bengaluru', pincode: '560001', state: 'Karnataka' };
  assert.ok('address' in cleanAddress(good));
  assert.match(addressProblems({ ...good, state: 'Kerala' }).pincode ?? '', /Karnataka/);
});

check('a UPI ID must have a real handle', () => {
  assert.equal(upiProblem('shop.name@okaxis'), null);
  assert.equal(upiProblem('demo-lotus@upi'), null);
  assert.equal(upiProblem(''), null);
  assert.ok(upiProblem('test-claude@nobank'));
  assert.ok(upiProblem('no-at-sign'));
});

console.log(`buyer guards: ${passed} passed`);
