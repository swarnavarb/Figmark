/**
 * Smoke test for the nineteenth scan's fixes: work cut short halfway is
 * finished or never happened, trying again does it once, things done at the
 * same moment all count, and nothing one person does fills or empties what
 * everybody shares. Run `npm run build:api && npm run build:fixtures` first.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import {
  C, O, PROOF, SHOT, StaleWriteError, call, cancel, cart, changeOrder, changeUser, check, claim, ctx, dist, fns, listing, newBuyer, order, paidOrder, repository, req,
  seller, settle, signIn, storesOwn, wallet, won,
} from './race-kit.mjs';

const at = (file) => import(new URL(file, fns));
const api = (file) => import(new URL(`api/src/${file}`, dist));
const [BI, CU, D, LY, PO, PRE, SW] = await Promise.all([
  at('billing-routes.js'), at('customer-routes.js'), at('dispute-routes.js'), at('loyalty-routes.js'), at('preorder-routes.js'), at('preorder.js'), at('service-work-routes.js'),
]);
const [CM, J, LO, M, RL, SH, storage, { creditStoreId }] = await Promise.all([
  api('community.js'), api('jobs.js'), api('loyalty.js'), api('moderation.js'), api('rate-limit.js'), api('share.js'), api('storage/index.js'),
  import(new URL('shared/billing.js', dist)),
]);
const to = (route, who, params, body, query = {}) => route({ ...req({ headers: who?.headers ?? {}, params, body }), query: new URLSearchParams(query) }, ctx);
const ok = async (answer) => {
  const { status, jsonBody } = await answer;
  assert.ok(status < 300, `${status} ${JSON.stringify(jsonBody)}`);
  return jsonBody;
};
/** Hundreds of buyers are needed: hashing the one password they all share takes no time here. */
const { scrypt } = crypto;
crypto.scrypt = (password, salt, length, options, done) => scrypt(password, salt, length, password === 'longenough1' ? { N: 2 } : options, done);
syncBuiltinESMExports();
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString();
const user = (who) => repository.getUserById(who.id);
const notices = async (who, title) => (await repository.listNotifications(who.id, 200)).filter((row) => title.test(row.title)).length;
const realTimeout = globalThis.setTimeout;
const pause = (ms) => new Promise((resolve) => { realTimeout(resolve, ms); });

// One request at a time until the races below, so the store's pretend journeys need not take any time.
const hurried = (fn, ms, ...rest) => (ms <= 10 ? setImmediate(fn, ...rest) : realTimeout(fn, ms, ...rest));
globalThis.setTimeout = hurried;

/* ── A database that goes away ───────────────────────────────────────────── */

/** Every way of writing goes through here, so a request can be cut short at any one of them. */
let cut = null;
const proto = Object.getPrototypeOf(repository);
for (const name of Object.getOwnPropertyNames(proto)) {
  if (!/^(create|update|save|mutate|change|take|delete|add|send|assign)/.test(name)) continue;
  const real = Object.getOwnPropertyDescriptor(repository, name)?.value ?? proto[name];
  Object.defineProperty(repository, name, {
    configurable: true, writable: true, enumerable: true,
    value: async (...args) => {
      if (cut) {
        cut.writes += 1;
        const gone = cut.once ? cut.writes === cut.at : cut.writes >= cut.at;
        if (gone) throw Object.assign(new Error('Request rate is large'), { code: 429 });
      }
      return real.apply(repository, args);
    },
  });
}
/** Without its log lines, and without the waits between tries. */
const quietly = async (work) => {
  const { error, warn } = console;
  Object.assign(console, { error: () => {}, warn: () => {} });
  const before = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...rest) => hurried(fn, ms <= 5_000 ? 1 : ms, ...rest);
  try {
    return await work();
  } finally {
    Object.assign(console, { error, warn });
    globalThis.setTimeout = before;
  }
};
/** The clocks, a while later. */
const clock = async () => {
  const real = Date.now;
  Date.now = () => real() + 10 * 60_000;
  try {
    await J.runDueJobs(repository, Date.now());
    await PRE.closeDuePreOrders(repository, new Date());
    await PRE.closeDuePreOrders(repository, new Date(Date.now()));
  } finally {
    Date.now = real;
  }
};
/**
 * The same thing done over and over, the database gone from the first write
 * on, then the second, then the third, until it is done untouched. After each,
 * with the database back and the clocks run, `see` says whether it happened -
 * and throws if only some of it did. An answer that it worked must be true.
 */
const everyCut = async (setup, act, see) => {
  const seen = new Set();
  // Once untouched: what is only written the first time would shift the count.
  await changeUser(seller.id, { cancelFlag: null });
  await act(await setup());
  for (const once of [false, true]) {
    for (let n = 1; ; n += 1) {
      assert.ok(n < 60, 'it never finished');
      const c = await setup();
      await changeUser(seller.id, { cancelFlag: null });
      // What the set-up left running in the background is not what is cut short.
      await pause(15);
      const { answer, reached } = await quietly(async () => {
        cut = { at: n, writes: 0, once };
        const got = await act(c);
        await pause(15);
        const state = { answer: got, reached: cut.writes >= n };
        cut = null;
        await clock();
        return state;
      });
      const where = `${once ? 'one failure' : 'cut'} at write ${n}, answered ${answer.status} ${answer.jsonBody?.error ?? ''}`;
      let happened;
      try {
        happened = await see(c, answer);
      } catch (err) {
        throw new Error(`${where}: ${err.message}`, { cause: err });
      }
      if (answer.status < 300) assert.ok(happened, `${where}: said it worked`);
      seen.add(happened);
      if (!reached) {
        assert.ok(happened, `nothing was in its way: ${answer.status} ${JSON.stringify(answer.jsonBody)}`);
        break;
      }
    }
  }
  assert.ok(seen.has(true));
};
/** All of these, or none of them. */
const together = (facts) => {
  const values = Object.values(facts);
  assert.ok(values.every((value) => value === values[0]), JSON.stringify(facts));
  return values[0];
};

const spent = async (who) => (await wallet(who))[0].spentMinor;
const ledgerFor = async (who) => (await CM.loadLedger(repository)).filter((entry) => entry.payerId === who.id).length;
const stockOf = async (item) => (await repository.getListing(item.id)).quantityAvailable;
const soldOf = async (item) => (await repository.getListing(item.id)).soldCount ?? 0;
const withCredit = async () => {
  const b = await newBuyer();
  await changeUser(b.id, { storeCredits: [won(40_000)] });
  return b;
};

/** Straight to it: the shared `claim` writes to the shop first, which is not part of what is cut short. */
const pay = (who, id) => call(O.claimPaymentRoute, who, id, { reference: 'UTR1', screenshot: SHOT });

/* ── Cut short: all of it or none ────────────────────────────────────────── */

await check('an order is placed with its stock, credit and payment, or is still a checkout', 1, () => everyCut(
  async () => { const b = await withCredit(); const l = await listing(); return { b, l, id: await cart(b, l) }; },
  (c) => pay(c.b, c.id),
  async (c) => {
    const o = await order(c.id);
    assert.equal(o.placing ?? null, null);
    assert.equal(await soldOf(c.l), 0, 'nothing is sold before the shop has the money');
    return together({
      placed: o.placedAt !== null, claimed: o.paymentStatus === 'claimed', credit: (await spent(c.b)) === 40_000,
      onIt: (o.payments ?? []).some((payment) => payment.kind === 'credit'), stock: (await stockOf(c.l)) === 19,
    });
  },
));

await check('an order paid for with credit alone is paid when it is placed', 1, () => everyCut(
  async () => { const b = await newBuyer(); await changeUser(b.id, { storeCredits: [won(200_000)] }); const l = await listing(); return { b, l, id: await cart(b, l) }; },
  (c) => pay(c.b, c.id),
  async (c) => {
    const o = await order(c.id);
    return together({ placed: o.placedAt !== null, status: o.status === 'confirmed', paid: o.paymentStatus === 'paid', credit: (await spent(c.b)) === 100_000, stock: (await stockOf(c.l)) === 19 });
  },
));

await check('a cancelled order gives back its stock and credit, and the buyer hears once', 1, () => everyCut(
  async () => { const b = await withCredit(); const l = await listing(); return { b, l, id: await paidOrder(b, l) }; },
  (c) => cancel(c.id),
  async (c) => {
    const o = await order(c.id);
    const told = await notices(c.b, /cancelled your order/);
    assert.ok(told <= 1, `told ${told} times`);
    return together({
      off: o.status === 'payment_reversal_pending', credit: (await spent(c.b)) === 0, stock: (await stockOf(c.l)) === 20, told: told === 1,
    });
  },
));

await check('an order whose payment never came gives back its stock and credit', 1, () => everyCut(
  async () => { const b = await withCredit(); const l = await listing(); const id = await cart(b, l); await ok(claim(b, id)); return { b, l, id }; },
  (c) => settle(c.id, { accept: false, reason: 'Nothing came' }),
  async (c) => {
    const o = await order(c.id);
    return together({ off: o.status !== 'pending_payment', credit: (await spent(c.b)) === 0, stock: (await stockOf(c.l)) === 20 });
  },
));

await check('Pro that was paid for is in the ledger, once', 1, () => everyCut(
  async () => ({ b: await newBuyer() }),
  (c) => to(BI.buyProRoute, c.b, {}, { months: 3 }),
  async (c) => {
    const { pro } = await user(c.b);
    const booked = await ledgerFor(c.b);
    assert.ok(booked <= 1);
    return together({ pro: (pro?.history ?? []).length === 1, booked: booked === 1 });
  },
));

await check('a platform fee that was paid is in the ledger, once', 1, () => everyCut(
  async () => ({ b: await newBuyer() }),
  async (c) => {
    const { settleFees } = await api('billing.js');
    return settleFees(repository, await user(c.b), 5_000, c.b.id, { settlements: [] }).then(() => ({ status: 200 }), () => ({ status: 500 }));
  },
  async (c) => {
    const paid = (await repository.getSiteContent(`fee-settlements-${c.b.id}`))?.data.settlements.length ?? 0;
    return together({ paid: paid === 1, booked: (await ledgerFor(c.b)) === 1 });
  },
));

const giftsOf = async (id) => (await repository.getSiteContent(id))?.data.gifts ?? [];
await check('store credit sent to somebody is in their wallet and both lists, once', 1, () => everyCut(
  async () => ({ b: await newBuyer() }),
  (c) => to(BI.giveRoute, seller, {}, { recipient: c.b.id, amountMinor: 5_000, method: 'credit', reason: 'Sorry for the wait' }),
  async (c) => {
    const [got, listed, sent] = [
      (await wallet(c.b)).length, (await giftsOf(`gifts-in-${c.b.id}`)).length, (await giftsOf(`store-gifts-${seller.id}`)).filter((gift) => gift.recipientId === c.b.id).length,
    ];
    assert.ok(Math.max(got, listed, sent, await notices(c.b, /gave you/)) <= 1);
    return together({ got: got === 1, listed: listed === 1, sent: sent === 1 });
  },
));

await check('a part refund is recorded once, whether or not the chat could be told', 1, () => everyCut(
  async () => { const b = await newBuyer(); return { b, id: await paidOrder(b, await listing()) }; },
  (c) => call(O.startRefundRoute, seller, c.id, { amountMinor: 30_000, reason: 'Scratched box', screenshotUrl: PROOF }),
  async (c, answer) => {
    const refunds = async () => ((await order(c.id)).credits ?? []).filter((credit) => credit.origin === 'manual').length;
    // Told it failed, a shop presses again.
    if (answer.status >= 300) await ok(call(O.startRefundRoute, seller, c.id, { amountMinor: 30_000, reason: 'Scratched box', screenshotUrl: PROOF }));
    assert.equal(await refunds(), 1);
    return true;
  },
));

await check('a dispute is on its order and paid for, or was never opened', 1, () => everyCut(
  async () => {
    const b = await newBuyer();
    const id = await paidOrder(b, await listing());
    await changeOrder(id, { status: 'delivered', completedAt: day(-1), receivedAt: day(-1), placedAt: day(-20), checkpoints: { dispatched: day(-6), delivered: day(-1) } });
    return { b, id };
  },
  (c) => call(O.flagDisputeRoute, c.b, c.id, { reasonCode: 'item_damaged', reason: 'It arrived broken in the box today.' }),
  async (c) => together({
    opened: (await repository.listDisputesForOrder(c.id)).length === 1, linked: ((await order(c.id)).disputeLinks ?? []).length === 1, booked: (await ledgerFor(c.b)) === 1,
  }),
));

const LOYAL = [{ kind: 'cashback_flat', amountMinor: 5_000 }, { kind: 'percent_off', bp: 2_500 }];
await changeUser(seller.id, { pro: { until: day(100), grants: [], history: [] } });
const { card } = await ok(to(LY.saveCardRoute, seller, {}, { name: 'Card', rewards: LOYAL }));
await check('cashback a card says it gave is in the wallet, once', 1, async () => {
  const setup = async () => {
    const b = await newBuyer();
    const id = await paidOrder(b, await listing());
    await changeOrder(id, { status: 'delivered', completedAt: day(0), receivedAt: day(0) });
    return { b, id };
  };
  await everyCut(setup, (c) => LO.syncLoyalty(repository, c.b.id, seller.id).then(() => ({ status: 200 }), () => ({ status: 500 })), async (c) => {
    // Looked at again, as every visit to the card does.
    await LO.syncLoyalty(repository, c.b.id, seller.id);
    const cash = (await wallet(c.b)).filter((credit) => credit.id.startsWith('loyalty:'));
    assert.equal(cash.length, 1, 'credited once, however it was cut short');
    assert.ok(await notices(c.b, /cashback/) <= 1);
    return true;
  });
});
void card;

/* ── The studio ──────────────────────────────────────────────────────────── */

const studio = (await repository.listServiceStoreOwners('artist'))[0];
const artist = await signIn(studio.email);
const photos = await storage.getPhotoStore();
const shotOf = async (who) => (await photos.upload(new Uint8Array(Buffer.from('PNG')), 'image/png', who.id)).url;
const address = { name: 'Meera', phone: '+919876543210', line: '12 Test Road, Flat 3', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' };
let made = 0;
const pieceFor = async (credit) => {
  const b = await newBuyer();
  if (credit) await changeUser(b.id, { storeCredits: [{ ...won(credit), storeId: creditStoreId('artist', studio.id), kind: 'artist' }] });
  const pieceId = `pc_cut${made += 1}`;
  const { artistProfile } = await user(studio);
  const piece = { id: pieceId, url: '/api/photos/p.jpg', title: 'Painting', caption: '', availability: 'ready', priceMinor: 500_000, heldFor: null, soldAt: null };
  await changeUser(studio.id, { artistProfile: { ...artistProfile, payment: { upiId: 'studio@okaxis' }, portfolio: [piece, ...(artistProfile.portfolio ?? []).slice(0, 4)] } });
  return { b, pieceId, shot: await shotOf(b) };
};
const buyPiece = (c) => to(SW.buyPieceRoute, c.b, { ownerId: studio.id, pieceId: c.pieceId }, {});
const actAs = (who, c, body) => to(SW.requestActRoute, who, { kind: 'artist', ownerId: studio.id, id: c.id }, body);
const payPiece = (c) => actAs(c.b, c, { action: 'pay', address, screenshotUrl: c.shot });
const reserved = async (credit) => { const c = await pieceFor(credit); c.id = (await ok(buyPiece(c))).request.id; return c; };
const claimed = async (credit) => { const c = await reserved(credit); await ok(payPiece(c)); return c; };
const pieceOf = async (c) => (await user(studio)).artistProfile.portfolio.find((piece) => piece.id === c.pieceId);
const requestOf = async (c) => (await repository.listServiceWork(`artist:${studio.id}`, 'request', 500)).find((row) => row.customerId === c.b.id);

await check('an artwork is reserved for a request that exists', 1, () => everyCut(
  () => pieceFor(), buyPiece, async (c) => together({ held: Boolean((await pieceOf(c)).heldFor), asked: Boolean(await requestOf(c)) }),
));
await check('store credit is taken for an artwork only with the payment it is for', 1, () => everyCut(
  () => reserved(40_000), payPiece,
  async (c) => together({ spent: (await spent(c.b)) === 40_000, claimed: (await requestOf(c)).payment?.creditMinor === 40_000 }),
));
await check('paying for an artwork again, straight after it was cut short, still counts their store credit', 1, async () => {
  const c = await reserved(40_000);
  // The credit is taken, and then nothing more can be written.
  const real = storesOwn('saveServiceWork');
  const own = storesOwn('updateUser');
  let gone = false;
  repository.saveServiceWork = async () => { gone = true; throw new Error('Request rate is large'); };
  repository.updateUser = async (row) => { if (gone) throw new Error('Request rate is large'); return own(row); };
  assert.equal((await quietly(() => payPiece(c))).status, 500);
  Object.assign(repository, { saveServiceWork: real, updateUser: own });
  assert.equal(await spent(c.b), 40_000);
  const soon = await payPiece(c);
  assert.deepEqual([soon.status, soon.jsonBody.error], [409, 'still_paying']);
  const { now } = Date;
  Date.now = () => now() + 30_000;
  try { await ok(payPiece(c)); } finally { Date.now = now; }
  assert.equal(await spent(c.b), 40_000);
  assert.equal((await requestOf(c)).payment.creditMinor, 40_000);
});
await check('an artwork paid for is sold', 1, () => everyCut(
  () => claimed(0), (c) => actAs(artist, c, { action: 'confirm_payment' }),
  async (c) => together({ paid: (await requestOf(c)).status === 'paid', sold: Boolean((await pieceOf(c)).soldAt) }),
));
await check('an artwork the artist cancels is back on sale, and its buyer has their credit', 1, () => everyCut(
  async () => { const c = await claimed(40_000); await ok(actAs(artist, c, { action: 'confirm_payment' })); return c; },
  (c) => actAs(artist, c, { action: 'decline', note: 'It fell and broke', restock: true }),
  async (c) => {
    const piece = await pieceOf(c);
    return together({ over: (await requestOf(c)).status === 'cancelled', free: !piece.heldFor && !piece.soldAt, credit: (await spent(c.b)) === 0 });
  },
));

/* ── Pre-orders ──────────────────────────────────────────────────────────── */

await check('a pre-order the shop calls off is called off for everybody', 1, () => everyCut(
  async () => {
    const l = await listing({ preOrder: { fillThreshold: 5, cutoffAt: day(20) }, quantityAvailable: 50 });
    const people = [await newBuyer(), await newBuyer(), await newBuyer()];
    const ids = [];
    for (const b of people) ids.push(await paidOrder(b, l));
    return { l, people, ids };
  },
  (c) => to(PO.preOrderDecideRoute, seller, { id: c.l.id }, { action: 'cancel', reason: 'The maker dropped it' }),
  async (c) => {
    const { preOrder } = await repository.getListing(c.l.id);
    assert.equal(preOrder.closing ?? null, null);
    const off = (await Promise.all(c.ids.map(order))).map((o) => o.status === 'payment_reversal_pending');
    const told = await Promise.all(c.people.map((b) => notices(b, /called off/)));
    assert.ok(told.every((n) => n <= 1), `told ${told}`);
    if (preOrder.closedAt) assert.equal(preOrder.filledCount, 3, 'it still says how far it got');
    return together({ closed: Boolean(preOrder.closedAt), ...Object.fromEntries(off.map((value, i) => [`off${i}`, value])) });
  },
));

await check('nobody can book a pre-order that is being called off', 1, async () => {
  const l = await listing({ preOrder: { fillThreshold: 5, cutoffAt: day(20) }, quantityAvailable: 50 });
  const b = await newBuyer();
  const id = await cart(b, l);
  const fresh = await repository.getListing(l.id);
  await repository.updateListing({ ...fresh, preOrder: { ...fresh.preOrder, closing: { by: 'x', until: day(1), how: 'called_off', why: '' } } });
  assert.equal((await claim(b, id)).status, 409);
});

/* ── At the same moment ──────────────────────────────────────────────────── */

globalThis.setTimeout = realTimeout;
const share = { referrerName: 'R', referrerHandle: null, amountMinor: 10_000, buyerOffMinor: null, paidAt: null, paidReference: null };
await check('sales through one link at the same moment all count, and nobody is turned away', 3, async () => {
  const friend = await newBuyer();
  const l = await listing();
  const sales = [];
  for (let i = 0; i < 6; i += 1) {
    const b = await newBuyer();
    const id = await cart(b, l);
    await changeOrder(id, { affiliate: { ...share, referrerId: friend.id } });
    sales.push([b, id]);
  }
  await changeUser(seller.id, { cancelFlag: null });
  const answers = await Promise.all(sales.map(([b, id]) => pay(b, id)));
  assert.deepEqual(answers.map(({ status }) => status), sales.map(() => 200));
  assert.deepEqual([...(await user(friend)).affiliateOrderIds].sort(), sales.map(([, id]) => id).sort());
});

await check('orders of one item cancelled at the same moment each give back their own', 3, async () => {
  // Every change to an item loses to one that got there first, as in Cosmos.
  const before = storesOwn('changeListing');
  repository.changeListing = async (id, sellerId, change) => {
    for (let go = 0; go < 20; go += 1) {
      const current = await repository.getListing(id);
      const next = change(structuredClone(current));
      if (!next) return null;
      try {
        return await repository.updateListing({ ...next, _etag: current._etag });
      } catch (err) {
        if (!(err instanceof StaleWriteError)) throw err;
      }
    }
    throw new StaleWriteError();
  };
  try {
    const l = await listing();
    const sales = [];
    for (let i = 0; i < 4; i += 1) { const b = await newBuyer(); sales.push([b, await paidOrder(b, l)]); }
    await changeUser(seller.id, { cancelFlag: null });
    const answers = await Promise.all(sales.map(([, id]) => cancel(id)));
    assert.deepEqual(answers.map(({ status }) => status), sales.map(() => 200));
    await pause(50);
    assert.equal(await stockOf(l), 20);
    for (const [b] of sales) assert.equal(await notices(b, /cancelled your order/), 1);
  } finally {
    repository.changeListing = before;
  }
});

await check('friends who join on one invite at the same moment all count', 3, async () => {
  const host = await newBuyer();
  const code = await SH.inviteCodeFor(repository, await user(host));
  const friends = [await newBuyer(), await newBuyer(), await newBuyer(), await newBuyer()];
  await Promise.all(friends.map((who) => SH.claimInvite(repository, { headers: new Headers({ cookie: `${SH.INVITE_COOKIE ?? 'fm_inv'}=${code}` }) }, who.id)));
  const joined = (await Promise.all(friends.map(user))).filter((who) => who.invitedBy).length;
  assert.equal(joined, 4);
  assert.equal((await user(host)).invitees.length, 4);
});

await check('one bump point lifts one item, however many are pressed at once', 3, async () => {
  const items = [await listing(), await listing(), await listing(), await listing()];
  const shop = await user(seller);
  await changeUser(seller.id, { quest: { ...(shop.quest ?? {}), bumps: 1 }, sellerProfile: { ...shop.sellerProfile, growth: { claimed: {}, spotlights: 0 } } });
  await Promise.all(items.map((item) => call(C.bumpListingRoute, seller, item.id, {})));
  const lifted = (await Promise.all(items.map((item) => repository.getListing(item.id)))).filter((item) => item.bumpedAt).length;
  assert.equal(lifted, 1);
});

await check('filing an item in a lot keeps a sale and a new price made meanwhile', 1, async () => {
  const { CosmosRepository } = await api('data/cosmos-repository.js');
  const store = new CosmosRepository({ endpoint: 'https://localhost:8081', key: 'a2V5', databaseId: 't' });
  let doc = { id: 'l1', sellerId: 's', quantityAvailable: 5, priceMinor: 100 };
  let etag = 1;
  store.container = () => ({
    item: () => ({
      read: async () => { const got = { resource: structuredClone(doc), etag: `"${etag}"` }; await pause(5); return got; },
      replace: async (next, options) => {
        if (options?.accessCondition && options.accessCondition.condition !== `"${etag}"`) throw Object.assign(new Error('412'), { code: 412 });
        doc = structuredClone(next);
        etag += 1;
        return { resource: structuredClone(doc) };
      },
    }),
  });
  const filing = store.assignListingsToLot('s', ['l1'], 'lot1');
  await pause(1);
  doc = { ...doc, quantityAvailable: 4, priceMinor: 999 };
  etag += 1;
  await filing;
  assert.deepEqual([doc.lotId, doc.quantityAvailable, doc.priceMinor], ['lot1', 4, 999]);
});

/* ── Shared by everybody ─────────────────────────────────────────────────── */

globalThis.setTimeout = hurried;
const vouchers = async () => (await ok(to(BI.opsVouchersRoute, seller, {}))).vouchers;
const makeVouchers = (body) => to(BI.opsMakeVouchersRoute, seller, {}, body);
await check('a batch of codes is made once, though its write had to be tried again', 1, async () => {
  const before = (await vouchers()).length;
  const real = storesOwn('mutateSiteContent');
  repository.mutateSiteContent = async (id, change) => {
    if (id.startsWith('pro-vouchers')) change(structuredClone(await repository.getSiteContent(id)));
    return real(id, change);
  };
  let batch;
  try {
    batch = (await ok(makeVouchers({ days: 30, count: 50, prefix: 'X' }))).vouchers;
  } finally {
    repository.mutateSiteContent = real;
  }
  assert.equal(batch.length, 50);
  assert.equal((await vouchers()).length - before, 50);
});

await check('a code goes on working past the uses one document could hold, and older codes stay', 1, async () => {
  await ok(makeVouchers({ days: 30, code: 'BIGLAUNCH', maxUses: 100_000 }));
  await ok(makeVouchers({ days: 365, code: 'PRESSGIFT', maxUses: 1 }));
  const people = (n) => Array.from({ length: n }, (_, i) => ({ userId: `usr_${String(i).padStart(36, '0')}`, name: 'Someone Name', at: day(-1) }));
  // As a code used that often was stored before each use had a place of its own.
  await repository.mutateSiteContent('pro-vouchers', (current) => ({
    ...current, data: { ...current.data, vouchers: current.data.vouchers.map((voucher) => (voucher.code === 'BIGLAUNCH' ? { ...voucher, redeemed: people(14_000) } : voucher)) },
  }));
  for (let i = 1; i <= 3; i += 1) {
    const b = await newBuyer();
    await ok(to(BI.redeemVoucherRoute, b, {}, { code: 'BIGLAUNCH' }));
    const days = (Date.parse((await user(b)).pro.until) - Date.now()) / 86_400_000;
    assert.ok(days > 29 && days < 31);
    assert.equal((await to(BI.redeemVoucherRoute, b, {}, { code: 'BIGLAUNCH' })).jsonBody.error, 'bad_code', 'one each');
  }
  const big = (await vouchers()).find((voucher) => voucher.code === 'BIGLAUNCH');
  assert.equal((big.redeemed ?? []).length + (big.used ?? 0), 14_003);
  for (let i = 0; i < 11; i += 1) await ok(makeVouchers({ days: 10, count: 500, prefix: `B${i}` }));
  await ok(to(BI.redeemVoucherRoute, await newBuyer(), {}, { code: 'PRESSGIFT' }));
  assert.equal((await to(BI.redeemVoucherRoute, await newBuyer(), {}, { code: 'PRESSGIFT' })).jsonBody.error, 'bad_code', 'used up');
  for await (const doc of (await repository.listSiteContentBetween?.('pro-vouchers', 'pro-vouchers~') ?? [])) assert.ok(JSON.stringify(doc).length < 1_500_000);
});

await check('a code redeemed halfway is redeemed once when they try again', 1, async () => {
  let n = 0;
  await everyCut(
    async () => { const code = `CUT${n += 1}`; await ok(makeVouchers({ days: 30, code, maxUses: 1 })); return { b: await newBuyer(), code }; },
    (c) => to(BI.redeemVoucherRoute, c.b, {}, { code: c.code }),
    async (c) => {
      const had = ((await user(c.b)).pro?.history ?? []).length;
      if (!had) await ok(to(BI.redeemVoucherRoute, c.b, {}, { code: c.code }));
      assert.equal((await user(c.b)).pro.history.length, 1);
      return true;
    },
  );
});

await check('reports never outgrow their document, and none is lost', 1, async () => {
  const words = 'यह टिप्पणी गलत और अपमानजनक है। '.repeat(20);
  const report = (i) => ({
    id: `rpt_fill${i}`, kind: 'report', targetType: 'comment', targetId: `cmt_${i}`, parentId: 'l', authorId: 'a', excerpt: words.slice(0, 200), reporterId: 'r', reporterName: 'R',
    reason: words.slice(0, 500), status: 'open', createdAt: day(-1), resolvedAt: null, resolvedBy: null, resolutionNote: null,
  });
  for (let i = 0; i < 1_500; i += 100) await M.changeReports(repository, 'r', (reports) => [...reports, ...Array.from({ length: 100 }, (_, k) => report(i + k))]);
  const kept = (await M.loadReports(repository)).filter((row) => row.id.startsWith('rpt_fill'));
  assert.equal(new Set(kept.map((row) => row.id)).size, 1_500);
  const first = await repository.getSiteContent('content-reports');
  assert.ok(Buffer.byteLength(JSON.stringify(first)) < 1_500_000);
  await M.changeReports(repository, 'r', (reports) => reports.filter((row) => !row.id.startsWith('rpt_fill')));
});
await check('one person sends a day\'s worth of reports, not everybody\'s', 1, async () => {
  const limit = async () => RL.limited('usr_reporter', 'report', { force: true, now: clockAt += 61_000 });
  let clockAt = Date.now();
  let sent = 0;
  while (sent < 200 && !(await limit())) sent += 1;
  assert.ok(sent >= 20 && sent <= 60, `${sent}`);
});

await check('a shop writes to its customers once a day each, whatever else they were told', 1, async () => {
  const b = await newBuyer();
  await paidOrder(b, await listing());
  const send = () => ok(to(CU.messageGroupRoute ?? Object.entries(CU).find(([name]) => /message/i.test(name))[1], seller, {}, { buyerIds: [b.id], text: 'New drop tonight' }));
  assert.equal((await send()).sent, 1);
  const [row] = await repository.listNotifications(b.id, 1);
  for (let i = 0; i < 31; i += 1) await repository.saveNotification({ ...row, id: `ntf_other${i}`, kind: 'like', title: 'Somebody liked it', group: undefined, createdAt: new Date(Date.now() + i).toISOString() });
  const again = await send();
  assert.deepEqual([again.sent, again.recent], [0, 1]);
});
void D;

console.log('\nEverything the nineteenth scan found stays fixed.');
process.exit(0);
