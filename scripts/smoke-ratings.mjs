/**
 * Who may rate a page, a store or a product, how often, and how often its
 * owner hears about it (api/src/rating-guard.ts).
 */
import assert from 'node:assert/strict';
import { fns, dist, repository, ctx, req, good, check, seller, newBuyer, changeUser, passed } from './race-kit.mjs';

const { signupRoute } = await import(new URL('auth-routes.js', fns));
const { writePageReviewRoute } = await import(new URL('profile-routes.js', fns));
const { rateStoreRoute } = await import(new URL('store-routes.js', fns));
const { ratingRefusal, ratingIsNews } = await import(new URL('api/src/rating-guard.js', dist));
const { resetRateLimits } = await import(new URL('api/src/rate-limit.js', dist));

let unproven = 0;
/** Signed up a moment ago, with nothing confirmed. */
const stranger = async () => {
  unproven += 1;
  const { jsonBody } = await signupRoute(req({ body: {
    acceptTerms: true, displayName: `Stranger ${unproven}`, email: `stranger${unproven}@figmark.example`,
    phone: `+91900007${1000 + unproven}`, password: 'longenough1',
  } }), ctx);
  return { id: jsonBody.user.id, headers: { authorization: `Bearer ${jsonBody.token}` } };
};
const WORDS = 'Friendly, quick to answer and careful with the box.';
const ratePage = (who, rating = 5) => writePageReviewRoute(req({ headers: who.headers, params: { id: seller.id }, body: { rating, body: WORDS, side: 'seller' } }), ctx);
const heard = async () => (await repository.listNotifications(seller.id, 500)).filter((row) => row.kind === 'review_received').length;

await check('an account with nothing confirmed rates neither a page nor a store', 1, async () => {
  const who = await stranger();
  const answers = [
    await ratePage(who),
    await rateStoreRoute(req({ headers: who.headers, params: { kind: 'forwarder', ownerId: 'usr_fwd_lotus' }, body: { stars: 1, text: WORDS } }), ctx),
  ];
  for (const { status, jsonBody } of answers) {
    assert.equal(status, 403, JSON.stringify(jsonBody));
    assert.equal(jsonBody.error, 'verification_required');
    assert.match(jsonBody.message, /email/i);
    assert.doesNotMatch(jsonBody.message, /phone|whatsapp/i, 'the email is all it takes');
  }
});

await check('confirming the email is enough, without having bought anything', 1, async () => {
  const who = await stranger();
  const { email, verification } = await repository.getUserById(who.id);
  await changeUser(who.id, { verification: { ...verification, email: 'verified', proofs: { ...verification?.proofs, email: { address: email, at: new Date().toISOString() } } } });
  const { status, jsonBody } = await ratePage(who);
  assert.equal(status, 201, JSON.stringify(jsonBody));
});

await check('the shop hears of a new rating always, and of one being changed once a day', 1, async () => {
  const [one, two] = [await newBuyer(), await newBuyer()];
  const before = await heard();
  await good(ratePage(one, 4));
  assert.equal(await heard(), before + 1);
  for (let turn = 0; turn < 12; turn += 1) await good(ratePage(one, 1 + (turn % 5)));
  assert.equal(await heard(), before + 2, 'twelve changes, one more notice');
  const mine = (await repository.listStoreReviews(seller.id)).filter((row) => row.authorId === one.id);
  assert.deepEqual(mine.map((row) => row.rating), [2], 'every change was still saved');
  await good(ratePage(two, 5));
  assert.equal(await heard(), before + 3, 'somebody else is news');
});

await check('ratings are limited per person, and a new one is always news', 1, async () => {
  const who = await newBuyer();
  const user = { id: who.id, capabilities: { canBuy: true }, verification: {} };
  process.env.FIGMARK_RATE_LIMITS = 'on';
  resetRateLimits();
  try {
    let refused = null;
    for (let turn = 0; turn < 11; turn += 1) refused = await ratingRefusal(user);
    assert.equal(refused?.status, 429);
    assert.equal(await ratingRefusal({ ...user, id: 'usr_somebody_else' }), null);
    assert.equal(await ratingIsNews('prv_a', false), true);
    assert.equal(await ratingIsNews('prv_a', false), true);
  } finally {
    process.env.FIGMARK_RATE_LIMITS = 'off';
    resetRateLimits();
  }
});

console.log(`\n${passed} checks passed`);
process.exit(0);
