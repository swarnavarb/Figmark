/**
 * Timed sales, waitlists and platform fees, when two things happen at the same
 * moment: people asking to be reminded, a shop stopping a sale as the clock
 * runs it, a buyer leaving as they are accepted, a payment tapped twice.
 */
import assert from 'node:assert/strict';
import {
  C, fns, dist, repository, ctx, req, good, together, wins, check, later, seller, newBuyer, changeOrder, changeUser, listing, paidOrder, passed,
} from './race-kit.mjs';

const Sales = await import(new URL('power-sale-routes.js', fns));
const Clock = await import(new URL('power-sale.js', fns));
const Shelf = await import(new URL('showcase-routes.js', fns));
const Pre = await import(new URL('preorder-routes.js', fns));
const Bills = await import(new URL('billing-routes.js', fns));
const { loadLedger } = await import(new URL('api/src/community.js', dist));
const { feeTermsFor, DEFAULT_PRICING } = await import(new URL('shared/billing.js', dist));

const MINUTE = 60_000;
await changeUser(seller.id, { pro: { until: new Date(Date.now() + 9e9).toISOString(), grants: [] } });
// Writes the shared store does at once take a moment here, as they do in Cosmos.
for (const name of ['createPost', 'createListing', 'mutatePowerSale', 'mutateWaitlistEntry', 'deleteWaitlistEntry', 'saveWaitlistEntry', 'mutateSiteContent']) {
  const real = Object.getPrototypeOf(repository)[name];
  let step = 0;
  repository[name] = async (...args) => { step += 1; await later(1 + ((step * 5) % 4), () => undefined); return real.apply(repository, args); };
}

const asUser = (route, who, params, body) => route(req({ headers: who.headers, params, body }), ctx);
const item = (title) => ({
  title, description: 'x', category: 'Figures', condition: 'new_sealed', priceMinor: 30_000, publicPriceMinor: 40_000, afterPriceMinor: 40_000,
  quantityAvailable: 3, quantity: 3, deliveryEta: { minDays: 20, maxDays: 25 },
});
const openSale = async (name) => (await good(asUser(Sales.powerSaleCreateRoute, seller, {}, {
  name, openingBody: `${name} starts soon`, leadMinutes: 30, everyMinutes: 1, windowMinutes: 60, items: [item(`${name} one`), item(`${name} two`)],
}))).sale;
const saleNow = (sale) => repository.getPowerSale(seller.id, sale.id);
const remind = (who, sale, on = true) => asUser(Shelf.remindRoute, who, { sellerId: seller.id, id: sale.id }, { on });
const tick = (minutes) => Clock.tickPowerSales(repository, new Date(Date.now() + minutes * MINUTE));
const remindersOf = async (who, sale) => (await repository.listNotifications(who.id, 200)).filter((row) => row.id === `ntf_${sale.id}_remind_${who.id}` || row.id.includes(sale.id));

console.log('Timed sales');
await check('two people pressing "Remind me" together are both on the list', 6, async (round) => {
  const [one, two] = [await newBuyer(), await newBuyer()];
  const sale = await openSale(`Remind ${round}`);
  assert.equal(wins(await together(remind(one, sale), later(round % 3, () => remind(two, sale)))), 2);
  assert.deepEqual(new Set((await saleNow(sale)).reminders), new Set([one.id, two.id]));
});
await check('somebody who presses it while the first item is being written still gets their notice', 8, async (round) => {
  const [early, late] = [await newBuyer(), await newBuyer()];
  const sale = await openSale(`Late ${round}`);
  await good(remind(early, sale));
  await together(remind(late, sale), later(round * 2, () => tick(25).then(() => ({ status: 200 }))));
  const mine = await saleNow(sale);
  assert.ok(mine.reminders.includes(late.id));
  assert.ok(mine.items[0].postedAt, 'the first item was written ahead');
  for (const who of [early, late]) assert.ok((await remindersOf(who, sale)).length > 0, `${who === late ? 'late' : 'early'} was told`);
});
await check('a sale stopped while the clock is running it stays stopped, with nothing left behind', 14, async (round) => {
  const sale = await openSale(`Stop ${round}`);
  const [stopped] = await together(
    asUser(Sales.powerSaleStopRoute, seller, { id: sale.id }, {}),
    later(round * 2, () => tick(25).then(() => ({ status: 200 }))),
  );
  assert.equal(stopped, 200);
  await tick(35);
  const end = await saleNow(sale);
  assert.equal(end.status, 'cancelled');
  assert.ok(end.closedAt);
  assert.equal(end.items.filter((row) => row.postedAt && Date.parse(row.postedAt) > Date.now() + 26 * MINUTE).length, 0, 'nothing is waiting to show');
  // Whatever the clock had already dropped is an ordinary item in the shop.
  const items = (await repository.listListings({ sellerId: seller.id, includeHidden: true })).filter((row) => row.title.startsWith(`Stop ${round} `));
  assert.ok(items.every((row) => !row.unlisted), 'no item is left out of the catalog');
  assert.equal(items.length, end.items.filter((row) => row.listingId).length, 'and every one is written down');
});
await check('two taps on Stop are one stop', 4, async (round) => {
  const sale = await openSale(`Twice ${round}`);
  const stop = () => asUser(Sales.powerSaleStopRoute, seller, { id: sale.id }, {});
  await together(stop(), stop());
  assert.equal((await saleNow(sale)).status, 'cancelled');
  assert.equal((await stop()).status, 409);
});

console.log('Waitlists');
const fullPreOrder = async (title) => {
  const made = (await good(asUser(C.createListingRoute, seller, {}, {
    title, priceMinor: 90_000, category: 'Books & manga', quantityAvailable: 50, deliveryEta: { minDays: 20, maxDays: 25 },
    preOrder: { fillThreshold: 2, cutoffAt: new Date(Date.now() + 7 * 86_400_000).toISOString(), whenShort: 'cancel', whenFull: 'waitlist' },
  }))).listing;
  await paidOrder(await newBuyer(), made);
  await paidOrder(await newBuyer(), made);
  return made.id;
};
const wait = (who, id) => asUser(Pre.preOrderWaitlistRoute, who, { id }, {});
const decide = (id, entryId, action) => asUser(Pre.preOrderDecideRoute, seller, { id }, { action, entryId });
await check('a buyer who leaves as they are accepted has left', 10, async (round) => {
  const id = await fullPreOrder(`Leaving ${round}`);
  const buyer = await newBuyer();
  await good(wait(buyer, id));
  const [entry] = await repository.listWaitlist(id);
  const said = [];
  const heard = async (answer) => { const reply = await answer; said.push([reply.status, reply.jsonBody?.error]); return reply; };
  const [left, accepted] = await together(heard(wait(buyer, id)), later(round, () => heard(decide(id, entry.id, 'admit'))));
  const rows = await repository.listWaitlist(id);
  // Accepted before they asked to leave: they are told so, and hold the place.
  if (left === 409) assert.ok(rows[0]?.admittedAt && accepted === 200, `accepted first (${left}, ${accepted}, ${JSON.stringify(rows)}) ${JSON.stringify(said)}`);
  else assert.equal(rows.length, 0, `they were told they had left (${left}, ${accepted})`);
});
await check('accepted and turned away at once is one or the other', 6, async (round) => {
  const id = await fullPreOrder(`Both ${round}`);
  const buyer = await newBuyer();
  await good(wait(buyer, id));
  const [entry] = await repository.listWaitlist(id);
  await together(decide(id, entry.id, 'admit'), decide(id, entry.id, 'dismiss'));
  const [row] = await repository.listWaitlist(id);
  const told = (await repository.listNotifications(buyer.id, 50)).filter((note) => note.link === `/listing/${id}`);
  const offered = told.some((note) => note.kind === 'preorder_offer');
  // Turned away after being accepted is allowed, and they hear both; never one without its notice.
  assert.equal(offered, Boolean(row.admittedAt));
  assert.equal(told.some((note) => /could not take you/.test(note.title)), Boolean(row.rejectedAt));
});

console.log('Platform fees');
await check('fees paid twice at once are paid once', 6, async (round) => {
  const id = await paidOrder(await newBuyer(), await listing());
  await changeOrder(id, { feeTerms: feeTermsFor(DEFAULT_PRICING, 'shop', null) });
  const owed = (await good(asUser(Bills.myFeesRoute, seller, {}))).statement.owedMinor;
  assert.ok(owed > 0, 'something is owed');
  const paidSoFar = async () => (await loadLedger(repository)).filter((entry) => entry.kind === 'platform').length;
  const before = await paidSoFar();
  const pay = () => asUser(Bills.payFeesRoute, seller, {}, {});
  const statuses = await together(pay(), later(round % 4, pay));
  assert.equal(wins(statuses), 1, statuses.join());
  assert.equal(await paidSoFar(), before + 1);
  const { statement } = await good(asUser(Bills.myFeesRoute, seller, {}));
  assert.equal(statement.owedMinor, 0);
  assert.equal(statement.settlements.length, round + 1);
});

console.log(`\n${passed} checks passed`);
process.exit(0);
