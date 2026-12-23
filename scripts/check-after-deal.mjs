/**
 * A limited time deal that ends in a price rise, and the free-shipping clash.
 *
 * `settleDeal` is how every read of a listing sees the price that applies now:
 * the deal price until the deal's end, the full price after - read from the
 * clock, never written by a job. Run `npm run build:api` first.
 */
import assert from 'node:assert/strict';

const { settleDeal, afterDealProblem } = await import(new URL('../api/dist/shared/deals.js', import.meta.url));
const { shippingOfferClash } = await import(new URL('../api/dist/shared/offers.js', import.meta.url));

let passed = 0;
const check = (name, fn) => {
  fn();
  passed += 1;
  console.log(`  ok  ${name}`);
};

const hour = 3_600_000;
const now = Date.parse('2026-11-30T10:00:00Z');
const item = (afterAt) => ({
  priceMinor: 1_200_00, createdAt: '2026-11-20T10:00:00Z',
  afterDeal: { at: new Date(now + afterAt).toISOString(), priceMinor: 1_500_00 },
});

check('a running deal keeps the deal price, untouched', () => {
  const listing = item(2 * hour);
  assert.equal(settleDeal(listing, now), listing);
});

check('an ended deal reads at the full price, with the deal gone and the rise in the history', () => {
  const settled = settleDeal(item(-hour), now);
  assert.equal(settled.priceMinor, 1_500_00);
  assert.equal(settled.afterDeal, null);
  assert.deepEqual(settled.priceHistory.map((entry) => entry.priceMinor), [1_200_00, 1_500_00]);
});

check('a listing with no deal is returned as it is', () => {
  const listing = { priceMinor: 100_00, createdAt: '2026-11-20T10:00:00Z' };
  assert.equal(settleDeal(listing, now), listing);
});

check('the price after a deal must be in the future and above the deal price', () => {
  assert.equal(afterDealProblem({ at: new Date(now + hour).toISOString(), priceMinor: 1_500_00 }, 1_200_00, now), null);
  assert.match(afterDealProblem({ at: new Date(now - hour).toISOString(), priceMinor: 1_500_00 }, 1_200_00, now), /future/);
  assert.match(afterDealProblem({ at: new Date(now + hour).toISOString(), priceMinor: 1_200_00 }, 1_200_00, now), /higher/);
  assert.match(afterDealProblem({ at: new Date(now + 400 * 24 * hour).toISOString(), priceMinor: 1_500_00 }, 1_200_00, now), /365/);
});

check('free shipping and a free-shipping offer clash, whichever came first', () => {
  const offer = { kind: 'free_shipping', freeShipping: true };
  assert.ok(shippingOfferClash([offer], 0));
  assert.equal(shippingOfferClash([offer], 50_00), null);
  assert.equal(shippingOfferClash([], 0), null);
});

console.log(`\n${passed} after-deal checks passed`);
