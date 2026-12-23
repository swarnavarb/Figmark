/**
 * The offer planner: what one sale can cost a shop once item offers, an
 * affiliate commission and its link discount, Spread the word and loyalty are
 * all on - and the overlaps it asks the seller to choose about.
 *
 * Pure (see shared/offer-plan.ts), so each rule is one set of settings and one
 * assertion. Run `npm run build:api` first.
 */
import assert from 'node:assert/strict';

const plan = await import(new URL('../api/dist/shared/offer-plan.js', import.meta.url));
const { planOffers, worstCase, regularCase, planOverlaps, planSuggestions, applyPlanAction, driveOverlaps, offerPerUnitMinor, KEEP_WARN_SHARE,
  driveImpact, suggestDrive, listingPlanInput } = plan;

let passed = 0;
const check = (name, fn) => {
  fn();
  passed += 1;
  console.log(`  ok  ${name}`);
};

const base = (over = {}) => ({
  priceMinor: 100_000, shippingMinor: null, offers: [], commissionMinor: 0, linkOffMinor: 0,
  drive: null, anyDrive: false, loyalty: null, shopKnown: true, ...over,
});
const firstOrder = { id: 'f1', kind: 'first_order', discount: { type: 'percent', value: 10 } };
const drive = { rewardMinor: 5_000, welcomeMinor: 3_000, label: 'your shop' };

check('nothing on: the shop keeps the whole price', () => {
  const worst = worstCase(base());
  assert.equal(worst.keptMinor, 100_000);
  assert.equal(worst.buyerParts.length, 0);
});

check('a link discount comes off first, then the best offer on what is left - as the checkout does', () => {
  const worst = worstCase(base({ commissionMinor: 10_000, linkOffMinor: 10_000, offers: [firstOrder] }));
  // ₹1000 - ₹100 link = ₹900; 10% of ₹900 = ₹90; commission ₹100.
  assert.deepEqual(worst.buyerParts.map((part) => part.minor), [10_000, 9_000]);
  assert.equal(worst.payoutMinor, 10_000);
  assert.equal(worst.keptMinor, 100_000 - 10_000 - 9_000 - 10_000);
});

check('a link discount without a commission gives nothing', () => {
  assert.equal(worstCase(base({ linkOffMinor: 10_000 })).buyerSaveMinor, 0);
});

check('offers never add up: only the best money-off counts', () => {
  const offers = [
    { id: 'a', kind: 'prepay', discount: { type: 'percent', value: 3 } },
    { id: 'b', kind: 'early_bird', discount: { type: 'percent', value: 10 } },
  ];
  const regular = regularCase(base({ offers }));
  assert.equal(regular.buyerSaveMinor, 10_000);
});

check('a first-order offer is not counted for a buyer on their own, and repeat-buyer not for a new one', () => {
  const repeat = { id: 'r', kind: 'repeat_buyer', discount: { type: 'percent', value: 20 } };
  assert.equal(regularCase(base({ offers: [firstOrder] })).buyerSaveMinor, 0);
  assert.equal(worstCase(base({ offers: [repeat] })).buyerSaveMinor, 0);
});

check('bundle and buy-x-get-y are priced per unit at the quantity that earns them', () => {
  assert.equal(offerPerUnitMinor({ id: 'x', kind: 'buy_x_get_y', minItems: 2, freeQty: 1 }, 90_000), 30_000);
  assert.equal(offerPerUnitMinor({ id: 'y', kind: 'bundle', minItems: 3, bundlePriceMinor: 270_000 }, 100_000), 10_000);
});

check('free shipping costs the shop the fee it would have charged', () => {
  const worst = worstCase(base({ shippingMinor: 8_000, offers: [{ id: 's', kind: 'spend_free_shipping', minSpendMinor: 1 }] }));
  assert.equal(worst.buyerSaveMinor, 8_000);
});

check('a drive covering the item adds welcome credit for the buyer and credit for the sharer', () => {
  const worst = worstCase(base({ drive }));
  assert.equal(worst.buyerSaveMinor, 3_000);
  assert.equal(worst.payoutMinor, 5_000);
});

check('a loyalty money reward only replaces the offer when it is bigger', () => {
  const loyalty = { name: 'Card', moneyMinor: 20_000, words: '₹200 cashback' };
  assert.equal(regularCase(base({ loyalty, offers: [{ id: 'e', kind: 'early_bird', discount: { type: 'percent', value: 10 } }] })).buyerSaveMinor, 20_000);
});

check('link discount and first-order offer: the seller is asked, with three choices', () => {
  const overlaps = planOverlaps(base({ commissionMinor: 5_000, linkOffMinor: 5_000, offers: [firstOrder] }));
  const overlap = overlaps.find((entry) => entry.id === 'link_first_order');
  assert.ok(overlap);
  assert.deepEqual(overlap.choices.map((choice) => choice.action.type), ['remove_offer', 'set_link_off', 'keep']);
});

check('commission and a drive per-buyer credit: sharers paid twice is flagged', () => {
  const overlaps = planOverlaps(base({ commissionMinor: 5_000, drive }));
  assert.ok(overlaps.some((entry) => entry.id === 'commission_drive'));
  assert.ok(!planOverlaps(base({ commissionMinor: 5_000 })).some((entry) => entry.id === 'commission_drive'));
});

check('welcome credit on top of a first-order offer is flagged', () => {
  assert.ok(planOverlaps(base({ drive, offers: [firstOrder] })).some((entry) => entry.id === 'welcome_stack'));
});

check('a worst case under the safe share warns, and its suggested fix brings the shop back up to it', () => {
  const input = base({ commissionMinor: 30_000, linkOffMinor: 20_000 });
  const overlap = planOverlaps(input).find((entry) => entry.id === 'thin_margin');
  assert.ok(overlap);
  assert.equal(overlap.tone, 'warn');
  const lower = overlap.choices.find((choice) => choice.id === 'lower_link' || choice.id === 'drop_link');
  assert.ok(worstCase(applyPlanAction(input, lower.action)).keptShare >= KEEP_WARN_SHARE - 0.01);
});

check('a worst case that loses money is marked danger', () => {
  const overlap = planOverlaps(base({ priceMinor: 10_000, commissionMinor: 6_000, linkOffMinor: 3_900, drive })).find((entry) => entry.id === 'thin_margin');
  assert.equal(overlap.tone, 'danger');
});

check('suggestions never push the shop under the safe share or set up a new overlap', () => {
  const inputs = [
    base(), base({ multiple: true, shippingMinor: 5_000, advance: true, preOrder: true }),
    base({ drive, anyDrive: true }), base({ commissionMinor: 10_000, linkOffMinor: 10_000 }),
  ];
  for (const input of inputs) {
    const before = new Set(planOverlaps(input).map((entry) => entry.id));
    for (const suggestion of planSuggestions(input)) {
      if (suggestion.action.type === 'start_spread') continue;
      const next = applyPlanAction(input, suggestion.action);
      assert.ok(worstCase(next).keptShare >= KEEP_WARN_SHARE, suggestion.id);
      assert.ok(planOverlaps(next).every((entry) => entry.tone === 'info' || before.has(entry.id)), suggestion.id);
    }
  }
});

check('no commission is suggested while a drive covers the item, and no Spread when one runs', () => {
  const ids = planSuggestions(base({ drive, anyDrive: true })).map((entry) => entry.id);
  assert.ok(!ids.includes('affiliate'));
  assert.ok(!ids.includes('spread'));
  assert.ok(planSuggestions(base()).some((entry) => entry.id === 'affiliate'));
});

check('the summary lists everything on', () => {
  assert.deepEqual(planOffers(base({ commissionMinor: 5_000, linkOffMinor: 2_000, drive })).on, ['Affiliate ₹50', 'Link discount ₹20', 'Spread the word']);
});

check('a new drive is told about items that already welcome new buyers or pay commission', () => {
  const items = [
    { title: 'Mug', commissionMinor: 5_000, linkOffMinor: 0, firstOrder: false },
    { title: 'Cup', commissionMinor: 0, linkOffMinor: 0, firstOrder: true },
  ];
  const ids = driveOverlaps({ rewardMinor: 5_000, welcomeMinor: 3_000 }, items).map((entry) => entry.id);
  assert.deepEqual(ids, ['welcome_stack', 'commission_drive']);
  assert.deepEqual(driveOverlaps({ rewardMinor: 0, welcomeMinor: 0 }, items), []);
});

/* ── A drive across the shop's items ── */

const item = (id, over = {}) => ({ id, title: id, input: base(over) });

check('a saved listing reads as the item form does', () => {
  const input = listingPlanInput({
    id: 'l', title: 'L', priceMinor: 50_000, offers: [firstOrder], affiliate: { amountMinor: 4_000, buyerOffMinor: 1_000 },
    preOrder: null, advancePercent: 20, quantityMode: 'fixed', quantityAvailable: 3, privateFor: null, shippingMinor: 6_000,
  });
  assert.equal(input.commissionMinor, 4_000);
  assert.equal(input.linkOffMinor, 1_000);
  assert.equal(input.advance, true);
  assert.equal(input.multiple, true);
  const deal = listingPlanInput({ id: 'd', title: 'D', priceMinor: 50_000, affiliate: { amountMinor: 4_000 }, privateFor: 'u1', quantityAvailable: 1 });
  assert.equal(deal.commissionMinor, 0);
});

check('a shop-wide drive is priced on every item, lowest share first; an item drive only on its item', () => {
  const items = [item('a'), item('b', { commissionMinor: 30_000, linkOffMinor: 10_000 })];
  const shop = driveImpact({ rewardMinor: 5_000, welcomeMinor: 3_000 }, { kind: 'shop' }, items);
  assert.deepEqual(shop.rows.map((row) => row.id), ['b', 'a']);
  assert.ok(shop.rows.every((row) => row.covered));
  assert.equal(shop.rows[1].worst.keptMinor, 100_000 - 8_000);
  assert.ok(shop.rows[0].overlaps.some((overlap) => overlap.id === 'commission_drive'));
  const one = driveImpact({ rewardMinor: 5_000, welcomeMinor: 0 }, { kind: 'listing', listingId: 'a' }, items);
  assert.deepEqual(one.rows.map((row) => [row.id, row.covered]), [['b', false], ['a', true]]);
});

check('the suggested drive keeps every covered item at the safe share and doubles nothing up', () => {
  const shops = [
    [item('a'), item('b', { priceMinor: 30_000 })],
    [item('a'), item('b', { offers: [firstOrder] })],
    [item('a'), item('b', { commissionMinor: 5_000 })],
    [item('a', { priceMinor: 20_000, commissionMinor: 8_000 }), item('b')],
  ];
  for (const items of shops) {
    const suggestion = suggestDrive(items);
    assert.ok(suggestion);
    assert.ok(suggestion.rewardMinor + suggestion.welcomeMinor >= 1_000);
    const impact = driveImpact(suggestion, suggestion.target, items);
    for (const row of impact.rows.filter((entry) => entry.covered)) {
      assert.ok(row.worst.keptShare >= KEEP_WARN_SHARE, `${row.id} kept ${row.worst.keptShare}`);
      assert.ok(!row.overlaps.some((overlap) => overlap.id === 'commission_drive' || overlap.id === 'welcome_stack'), row.id);
    }
  }
});

check('the whole shop when it can afford it; the roomiest item without commission when not', () => {
  assert.deepEqual(suggestDrive([item('a'), item('b')]).target, { kind: 'shop' });
  assert.deepEqual(suggestDrive([item('a', { commissionMinor: 5_000 }), item('b')]).target, { kind: 'listing', listingId: 'b' });
  assert.equal(suggestDrive([item('a', { offers: [firstOrder] })]).welcomeMinor, 0);
  assert.equal(suggestDrive([item('a', { commissionMinor: 60_000 })]), null);
  assert.equal(suggestDrive([]), null);
});

console.log(`\n${passed} offer plan checks passed`);
