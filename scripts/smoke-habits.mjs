/**
 * Smoke test for the reminders and warnings that go out on their own:
 * deadlines about to be missed (orders, refunds, disputes, studio work) and
 * repeated behaviour in Social, at forwarders, at studios and in reviews.
 *
 * Every situation is checked on both sides of its line: said once when it is
 * due, and not said before it, twice, or to somebody it is not about.
 * Run `npm run build:api && npm run build:fixtures` first.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { useFixtures } from './fixtures.mjs';

await useFixtures();
const dist = new URL('../api/dist/', import.meta.url);
const fns = new URL('api/src/functions/', dist);
const from = (path) => import(new URL(path, dist));
const { loginRoute, signupRoute } = await import(new URL('auth-routes.js', fns));
const { verifiedSignup } = await import('./verified-signup.mjs');
const signup = verifiedSignup(signupRoute);
const W = await import(new URL('service-work-routes.js', fns));
const S = await import(new URL('store-routes.js', fns));
const social = await import(new URL('social-routes.js', fns));
const reports = await import(new URL('report-routes.js', fns));
const admin = await import(new URL('admin-routes.js', fns));
const D = await from('api/src/deadlines.js');
const H = await from('api/src/habits.js');
const rules = await from('shared/habits.js');
const dues = await from('shared/deadlines.js');
const { DEFAULT_LIMITS } = await from('shared/watch-limits.js');
const billing = await import(new URL('billing-routes.js', fns));
const { bringUpToDate } = await from('api/src/community.js');
const { loadOpsInbox } = await from('api/src/ops-inbox.js');
const { resetRateLimits } = await from('api/src/rate-limit.js');
const { getPhotoStore } = await from('api/src/storage/index.js');
const { getRepository } = await from('api/src/data/index.js');
const repository = await getRepository();
const photos = await getPhotoStore();
const { encode } = createRequire(new URL('../api/package.json', import.meta.url))('jpeg-js');

const ctx = { error: () => {}, log: () => {}, warn: () => {}, info: () => {} };
const req = (headers, params = {}, body, query = {}) => ({
  method: body === undefined ? 'GET' : 'POST', url: 'http://localhost/api/t', headers: new Headers(headers),
  query: new URLSearchParams(query), params, json: async () => { if (body === undefined) throw new Error('no body'); return body; },
});
const signIn = async (identifier) => {
  const { jsonBody } = await loginRoute(req({}, {}, { identifier, password: 'figmark123' }), ctx);
  return { headers: { authorization: `Bearer ${jsonBody.token}` }, id: jsonBody.user.id };
};
let phone = 9000100000;
const member = async (name) => {
  resetRateLimits();
  phone += 1;
  const made = await signup({ ...req({}, {}, { acceptTerms: true, displayName: name, email: `m${phone}@figmark.example`, phone: `+91${phone}`, password: 'longenough1' }) }, ctx);
  assert.ok(made.jsonBody.user, JSON.stringify(made.jsonBody));
  return { id: made.jsonBody.user.id, headers: { authorization: `Bearer ${made.jsonBody.token}` } };
};
const shot = async (by) => (await photos.upload(new Uint8Array(Buffer.from('PNG')), 'image/png', by)).url;
let passed = 0;
const check = async (name, fn) => { resetRateLimits(); await fn(); passed += 1; console.log(`  ok  ${name}`); };
const DAY = 86_400_000;
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
const notes = async (id, kind, words) => (await repository.listNotifications(id, 200)).filter((row) => row.kind === kind && (!words || words.test(`${row.title} ${row.body}`)));
const alerts = async (id, words) => (await loadOpsInbox(repository)).filter((row) => row.link === `users/${encodeURIComponent(id)}` && words.test(row.title));

const seller = await signIn('demo@figmark.in');
const buyer = await signIn('meera@figmark.in');
const base = await repository.getOrder('ord_2004');
const order = async (id, patch) => {
  const made = {
    ...structuredClone(base), id, buyerId: buyer.id, sellerId: seller.id, status: 'confirmed', paymentStatus: 'paid', checkpoints: {}, itemName: `Item ${id}`,
    hold: { ...structuredClone(base.hold), state: 'none' }, completedAt: null, receivedAt: null, reversal: null, credits: [], closure: null, dueTold: null, artistJob: null, etaFromAt: null,
    createdAt: ago(30), placedAt: ago(30), ...patch,
  };
  await repository.updateOrder(made);
  return made;
};

// What the demo orders are owed goes first, so each check reads only its own.
await D.sweepDueOrders(repository);
await D.sweepRefundReminders(repository);

console.log('deadlines');
await check('an order two days from its date reminds the shop once, and nobody else', async () => {
  await order('due_soon', { placedAt: ago(8.5), createdAt: ago(8.5), deliveryEta: { minDays: 5, maxDays: 10 } });
  await order('due_far', { placedAt: ago(2), createdAt: ago(2), deliveryEta: { minDays: 5, maxDays: 10 } });
  await order('due_quick', { placedAt: ago(0.2), createdAt: ago(0.2), deliveryEta: { minDays: 1, maxDays: 2 } });
  await order('due_unpaid', { placedAt: ago(8.5), createdAt: ago(8.5), paymentStatus: 'claimed', deliveryEta: { minDays: 5, maxDays: 10 } });
  await D.sweepDueOrders(repository);
  await D.sweepDueOrders(repository);
  const told = await notes(seller.id, 'order_due');
  assert.equal(told.filter((row) => /due_soon/.test(row.title)).length, 1);
  assert.match(told.find((row) => /due_soon/.test(row.title)).title, /^Due by /);
  assert.equal(told.filter((row) => /due_far|due_quick|due_unpaid/.test(`${row.title}${row.body}`)).length, 0);
  assert.equal((await notes(buyer.id, 'order_due', /due_soon/)).length, 0, 'the buyer is not worried before it is late');
});
await check('a late order tells both sides once; an old one or a delivered one says nothing', async () => {
  await order('late', { placedAt: ago(13), createdAt: ago(13), deliveryEta: { minDays: 5, maxDays: 10 } });
  await order('ancient', { placedAt: ago(60), createdAt: ago(60), deliveryEta: { minDays: 5, maxDays: 10 } });
  await order('arrived', { placedAt: ago(13), createdAt: ago(13), deliveryEta: { minDays: 5, maxDays: 10 }, checkpoints: { delivered: ago(4) } });
  await D.sweepDueOrders(repository);
  await D.sweepDueOrders(repository);
  for (const who of [seller.id, buyer.id]) {
    assert.equal((await notes(who, 'order_due', /Item late/)).length, 1);
    assert.equal((await notes(who, 'order_due', /ancient|arrived/)).length, 0);
  }
  assert.match((await notes(buyer.id, 'order_due', /Item late/))[0].body, /Message them for an update/);
});
await check('a new promised date starts its own reminder', () => {
  const now = Date.now();
  const row = { placedAt: ago(8.5), createdAt: ago(8.5), status: 'confirmed', paymentStatus: 'paid', hold: { state: 'none' }, deliveryEta: { minDays: 1, maxDays: 10 }, checkpoints: {} };
  const first = dues.orderDueStage(row, now, 2);
  assert.equal(first.stage, 'soon');
  const told = dues.toldStage(null, first.due, 'soon', new Date(now).toISOString());
  assert.equal(dues.orderDueStage({ ...row, dueTold: told }, now, 2), null);
  assert.equal(dues.orderDueStage({ ...row, dueTold: { ...told, due: '2020-01-01T00:00:00.000Z' } }, now, 2).stage, 'soon');
});
await check('an unsent refund is mentioned on day 3 and day 6, then left to the warning', async () => {
  assert.deepEqual(dues.refundReminderDays(7, DEFAULT_LIMITS), [3, 6]);
  assert.deepEqual(dues.refundReminderDays(1, DEFAULT_LIMITS), []);
  const reversal = (days) => ({ reversal: { initiatedAt: ago(days), amountMinor: 1_200_00, reversedAt: null }, status: 'payment_reversal_pending' });
  await order('ref_new', reversal(1));
  await order('ref_three', reversal(3.2));
  await order('ref_over', reversal(9));
  await D.sweepRefundReminders(repository);
  await D.sweepRefundReminders(repository);
  const three = await notes(seller.id, 'refund_due', /ref_three/);
  assert.equal(three.length, 1);
  assert.match(three[0].title, /₹1,200 is still owed to/);
  assert.equal((await notes(seller.id, 'refund_due', /ref_new|ref_over/)).length, 0);
  const row = await repository.getOrder('ref_three');
  await repository.updateOrder({ ...row, reversal: { ...row.reversal, initiatedAt: ago(6.1) } });
  await D.sweepRefundReminders(repository);
  assert.equal((await notes(seller.id, 'refund_due', /ref_three/)).length, 2);
});
await check('whoever must answer or decide a dispute is reminded a day before, once', async () => {
  // Not the manager themself: nobody decides a dispute they are a side of.
  const other = await member('Other Side');
  const some = (hours, days) => ({
    id: `dsp_${hours}_${days}`, orderId: null, sellerId: seller.id, lotId: null, reason: 'x', raisedBy: seller.id, raisedSide: 'seller', againstUserId: other.id,
    status: 'awaiting_response', createdAt: ago(days), updatedAt: ago(days), respondByAt: new Date(Date.now() + hours * 3_600_000).toISOString(),
    messages: [], managerIds: ['usr_escrow_meera'], rounds: [{ n: 1, managerId: 'usr_escrow_meera', managerName: 'M', assignedAt: ago(days), assignedBy: 'raiser', payment: null, escalatedBy: null, decision: null,
      decideBy: new Date(Date.now() + (hours + 2) * 3_600_000).toISOString() }], agreements: [], offers: [],
  });
  const soon = some(20, 2);
  const early = some(40, 1);
  for (const row of [soon, early]) { await repository.createDispute(row); await bringUpToDate(repository, row); await bringUpToDate(repository, row); }
  const about = async (who, row) => (await repository.listNotifications(who, 200)).filter((note) => note.kind === 'dispute_due' && note.link === `/dispute/${row.id}`);
  const manager = 'usr_escrow_meera';
  const all = [...await about(other.id, soon), ...await about(manager, soon)];
  assert.equal(all.filter((note) => /^Reply/.test(note.title)).length, 1);
  assert.equal(all.filter((note) => /^Decide/.test(note.title)).length, 1);
  assert.equal((await about(other.id, early)).length + (await about(manager, early)).length, 0);
});

console.log('freight forwarders');
const team = await signIn('ops@lotusfreight.example');
const lotus = 'usr_fwd_lotus';
const page = (await S.storePageRoute(req({}, { kind: 'forwarder', slug: 'lotus-freight' }), ctx)).jsonBody.store;
const answers = (awb, weight = 6) => Object.fromEntries(page.form.flatMap((field) => {
  const value = {
    awb, weight, items: [{ name: 'Statue', qty: 1, valueMinor: 9_00_000 }], battery: 'No battery',
    delivery: { name: 'Asha', phone: '9876543210', line: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' },
  }[field.key ?? ''];
  return value === undefined ? [] : [[field.id, value]];
}));
let awbs = 0;
const book = async (who, awb = `SFHABIT${++awbs}00`) => {
  resetRateLimits();
  const made = await W.submitRequestRoute(req(who.headers, { kind: 'forwarder', ownerId: lotus }, { subjectId: 'lane_gz_blr', answers: answers(awb) }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  return made.jsonBody.request.id;
};
const act = async (who, id, body, kind = 'forwarder', ownerId = lotus) => {
  resetRateLimits();
  const done = await W.requestActRoute(req(who.headers, { kind, ownerId, id }, body), ctx);
  assert.equal(done.status, 200, `${body.action}: ${JSON.stringify(done.jsonBody)}`);
  return done.jsonBody;
};
const bill = async (who, id, weightKg) => {
  for (const [by, body] of [[who, { action: 'send_in' }], [team, { action: 'receive' }], [team, { action: 'start' }], [team, { action: 'land' }]]) await act(by, id, body);
  return act(team, id, { action: 'bill', weightKg, photoUrls: ['/api/photos/scale.jpg'] });
};
const customers = [await member('Asha One'), await member('Bala Two'), await member('Chitra Three')];

await check('a bill well above the estimate says so to the customer; three warn the forwarder', async () => {
  const fair = await bill(customers[0], await book(customers[0]), 6);
  assert.equal(fair.request.bill.overPct, null, 'as estimated, nothing is said');
  for (const [index, customer] of customers.entries()) {
    const done = await bill(customer, await book(customer), 9);
    assert.equal(done.request.bill.overPct, 50);
    assert.equal((await notes(customer.id, 'service_store', /50% above the .* estimate/)).length, 1);
    assert.equal((await notes(lotus, 'behaviour_warning', /above the estimate/)).length, index === 2 ? 1 : 0);
  }
  assert.equal((await alerts(lotus, /estimate/)).length, 0, 'the team is not told about pricing');
});
await check('payments denied to two customers warn the store, to three tell the team; confirming takes it back', async () => {
  const rows = (await repository.listServiceRequestsBy(customers[0].id)).concat(await repository.listServiceRequestsBy(customers[1].id), await repository.listServiceRequestsBy(customers[2].id))
    .filter((row) => row.bill?.overPct);
  const by = (id) => customers.find((row) => row.id === id);
  const pay = async (row) => act(by(row.customerId), row.id, { action: 'pay', reference: 'UPI-1', screenshotUrl: await shot(row.customerId) });
  const deny = async (row) => { await pay(row); await act(team, row.id, { action: 'reject_payment', reason: 'Not here' }); };
  await deny(rows[0]);
  await deny(rows[0]);
  assert.equal((await notes(lotus, 'behaviour_warning', /payment never arrived/)).length, 0, 'one customer twice is one customer');
  await pay(rows[0]);
  await act(team, rows[0].id, { action: 'confirm_payment' });
  await deny(rows[1]);
  assert.equal((await notes(lotus, 'behaviour_warning', /payment never arrived/)).length, 0, 'the confirmed one no longer counts');
  await deny(rows[2]);
  assert.equal((await notes(lotus, 'behaviour_warning', /payment never arrived/)).length, 1);
  assert.equal((await alerts(lotus, /payments denied/)).length, 0);
  const third = await bill(customers[0], await book(customers[0]), 6);
  await deny(third.request);
  assert.equal((await alerts(lotus, /payments denied/)).length, 1);
});
await check('a tracking number used again warns the customer from the second time', async () => {
  const who = await member('Repeat Rao');
  await book(who, 'SAMEBOX12345');
  await book(who, 'SAMEBOX12345');
  assert.equal((await notes(who.id, 'behaviour_warning')).length, 0);
  await book(who, 'SAMEBOX12345');
  assert.equal((await notes(who.id, 'behaviour_warning', /tracking number/)).length, 1);
});
await check('three customers without their parcels tell the team, and never the forwarder', async () => {
  const before = (await notes(lotus, 'behaviour_warning')).length;
  for (const [index, customer] of customers.entries()) {
    const row = (await repository.listServiceRequestsBy(customer.id))[0];
    await repository.saveServiceWork({ ...row, status: 'shipped', tracking: { courier: 'Delhivery', awb: `D${index}`, at: ago(9) } });
    await act(customer, row.id, { action: 'not_received' });
    assert.equal((await alerts(lotus, /not received/)).length, index === 2 ? 1 : 0);
  }
  assert.equal((await notes(lotus, 'behaviour_warning')).length, before);
});

console.log('artists');
const picture = (paint, quality = 88) => {
  const data = Buffer.alloc(320 * 240 * 4);
  for (let y = 0; y < 240; y += 1) for (let x = 0; x < 320; x += 1) data.set([...paint(x / 320, y / 240), 255], (y * 320 + x) * 4);
  return new Uint8Array(encode({ data, width: 320, height: 240 }, quality).data);
};
const disc = (x, y) => ((x - 0.45) ** 2 + (y - 0.5) ** 2 < 0.08 ? [210, 40, 50] : [235, 230, 220]);
const stripes = (x, y) => (Math.floor((x + y) * 8) % 2 ? [30, 60, 200] : [10, 20, 40]);
const upload = async (paint, by, quality) => (await photos.upload(picture(paint, quality), 'image/jpeg', by)).url;
const studioOf = async (who, name, portfolio = []) => repository.updateUser({
  ...(await repository.getUserById(who.id)),
  artistProfile: {
    status: 'approved', companyName: name, directorySlug: name.toLowerCase().replace(' ', '-'), username: name.toLowerCase().replace(' ', ''), handle: name.toLowerCase().replace(' ', ''),
    listed: true, acceptingWork: true, payment: { upiId: 'a@upi' }, team: [], portfolio, services: [], offerings: [],
  },
});
const piece = (id, url) => ({ id, url, title: `Painting ${id}`, caption: '', availability: 'ready', priceMinor: 5_00_000, heldFor: null, soldAt: null });
const artist = await member('Isha Artist');
await studioOf(artist, 'Isha Studio', [piece('p1', '/api/photos/p1.jpg'), piece('p2', '/api/photos/p2.jpg')]);

await check('an artwork reserved and never paid counts as an unpaid order, until it is bought', async () => {
  const who = await member('Maybe Mani');
  const lapse = async (pieceId) => {
    resetRateLimits();
    const made = await W.buyPieceRoute(req(who.headers, { ownerId: artist.id, pieceId }, {}), ctx);
    assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
    const { id } = made.jsonBody.request;
    await repository.saveServiceWork({ ...(await repository.getServiceWork(`artist:${artist.id}`, id)), holdUntil: '2020-01-01T00:00:00.000Z' });
    assert.equal(await W.sweepLapsedPieces(repository), 1);
  };
  await lapse('p1');
  await lapse('p2');
  const holds = async () => ((await repository.getUserById(who.id)).unpaidHolds ?? []).filter((hold) => !hold.boughtAt).map((hold) => hold.listingId);
  assert.deepEqual(await holds(), ['piece:p1', 'piece:p2']);
  resetRateLimits();
  const { jsonBody: { request: { id } } } = await W.buyPieceRoute(req(who.headers, { ownerId: artist.id, pieceId: 'p1' }, {}), ctx);
  const address = { name: 'Mani', phone: '9876543210', line: '1 MG Road, Camp', city: 'Pune', state: 'Maharashtra', pincode: '411001' };
  await act(who, id, { action: 'pay', address, reference: 'UPI-9', screenshotUrl: await shot(who.id) }, 'artist', artist.id);
  await act(artist, id, { action: 'confirm_payment' }, 'artist', artist.id);
  assert.deepEqual(await holds(), ['piece:p2']);
});
await check('a studio is reminded three days before its finish date, and both sides once it is late', async () => {
  const job = (status, days, patch = {}) => ({
    id: 'job1', artistId: artist.id, artistName: 'Isha Studio', offeringName: 'Repaint', brief: '', refUrls: [], status, quoteMinor: 1, quoteNote: '', turnaroundDays: 10, method: 'direct', protectionFeeMinor: 0,
    payments: [], heldMinor: 0, releasedAt: null, photos: [], shipment: null, history: [{ at: ago(days), by: 'x', status: 'working', note: '' }], createdAt: ago(20), updatedAt: ago(20), ...patch,
  });
  const quiet = { deliveryEta: null, status: 'delivered' };
  await order('job_soon', { ...quiet, artistJob: job('working', 8) });
  await order('job_late', { ...quiet, artistJob: job('working', 11) });
  await order('job_wait', { ...quiet, artistJob: job('paid', 30) });
  await D.sweepStudioWork(repository);
  await D.sweepStudioWork(repository);
  assert.equal((await notes(artist.id, 'commission', /^Finish by .*job_soon/)).length, 1);
  assert.equal((await notes(artist.id, 'commission', /^Late: .*job_late/)).length, 1);
  assert.equal((await notes(buyer.id, 'commission', /job_late is taking longer/)).length, 1);
  assert.equal((await notes(buyer.id, 'commission', /job_soon|job_wait/)).length + (await notes(artist.id, 'commission', /job_wait/)).length, 0);

  // A request made on the studio's own page runs on the same clock, from the day its payment was confirmed.
  const { jsonBody: { request } } = await W.paymentLinkRoute(req(artist.headers, { kind: 'artist', ownerId: artist.id }, { title: 'Diorama', amountMinor: 1_00_000, customer: (await repository.getUserById(buyer.id)).username }), ctx);
  await repository.saveServiceWork({ ...(await repository.getServiceWork(request.storeId, request.id)), work: 'commission', status: 'in_progress', turnaroundDays: 10, payment: { confirmedAt: ago(12), at: ago(12) } });
  assert.equal(await D.sweepStudioWork(repository), 1);
  assert.equal(await D.sweepStudioWork(repository), 0);
  assert.equal((await notes(buyer.id, 'service_store', /Diorama is taking longer/)).length, 1);
});
await check('a portfolio photo from another studio is asked about, stays up, and can be confirmed', async () => {
  const other = await member('Other Artist');
  await studioOf(other, 'Other Studio');
  const save = (who, portfolio) => S.saveStoreRoute(req(who.headers, { kind: 'artist', ownerId: who.id }, {
    description: 'We paint resin figures by hand, slowly and with care.', city: 'Pune', country: 'India', portfolio,
    offerings: [{ id: 'o1', name: 'Repaint', priceFromMinor: 1_00_000, active: true }],
  }), ctx);
  const first = await save(artist, [{ id: 'orig', url: await upload(disc, artist.id), title: 'Red disc' }]);
  assert.equal(first.status, 200, JSON.stringify(first.jsonBody));
  assert.equal(first.jsonBody.store.portfolio[0].copyCheck ?? null, null, 'the first to post it is not asked');
  const mine = { id: 'own', url: await upload(stripes, other.id), title: 'Stripes of mine' };
  const taken = { id: 'copy', url: await upload(disc, other.id, 60), title: 'My disc' };
  const saved = await save(other, [mine, taken]);
  assert.equal(saved.status, 200, JSON.stringify(saved.jsonBody));
  const [a, b] = saved.jsonBody.store.portfolio;
  assert.equal(b.copyCheck.confirmedAt, null);
  assert.equal(a.copyCheck ?? null, null);
  await save(other, [mine, taken]);
  assert.equal((await notes(other.id, 'service_store', /your own work/)).length, 1, 'asked once, not on every save');
  assert.equal((await alerts(other.id, /portfolio/)).length, 1);
  const open = (await S.storePageRoute(req({}, { kind: 'artist', slug: 'other-studio' }), ctx)).jsonBody.store.portfolio;
  assert.equal(open.length, 2, 'it stays up');
  assert.ok(open.every((row) => !('copyCheck' in row)), 'visitors are not told');
  assert.equal((await S.confirmPieceRoute(req(artist.headers, { ownerId: other.id, pieceId: 'copy' }, {}), ctx)).status, 403);
  const said = await S.confirmPieceRoute(req(other.headers, { ownerId: other.id, pieceId: 'copy' }, {}), ctx);
  assert.ok(said.jsonBody.store.portfolio[1].copyCheck.confirmedAt);
  assert.equal((await S.confirmPieceRoute(req(other.headers, { ownerId: other.id, pieceId: 'own' }, {}), ctx)).status, 404);
});

console.log('Social');
await check('three bursts over the speed limit in a week warn, five tell the team', async () => {
  const who = await member('Spam Sam');
  const now = Date.now();
  for (let burst = 1; burst <= 5; burst += 1) {
    await H.noteTooFast(repository, who.id, 'message', now + burst * 600_000);
    await H.noteTooFast(repository, who.id, 'message', now + burst * 600_000 + 1);
    await H.noteTooFast(repository, who.id, 'react', now + burst * 600_000);
    assert.equal((await notes(who.id, 'behaviour_warning', /too fast/)).length, burst >= 3 ? 1 : 0);
    assert.equal((await alerts(who.id, /too fast/)).length, burst >= 5 ? 1 : 0);
  }
  // The real limiter reaches it.
  const fast = await member('Fast Farah');
  for (let index = 0; index < 11; index += 1) await social.createPostRoute(req(fast.headers, {}, { body: `Hello number ${index}` }), ctx);
  assert.equal((await H.loadHabits(repository, fast.id)).events.spam?.length, 1);
});
const report = (id, authorId, reporterId, targetId = id) => ({
  id, kind: 'dispute', targetType: 'post', targetId, parentId: 'usr_demo', authorId, reporterId, reason: 'x', excerpt: 'x', status: 'open', createdAt: ago(0), resolvedAt: null, resolvedBy: null, resolutionNote: null,
});
await check('a second removed post warns, a third tells the team; three turned-down reports earn a tip, not a warning', async () => {
  const { changeReports } = await from('api/src/moderation.js');
  const [writer, reporter, second] = [await member('Rude Ravi'), await member('Report Rita'), await member('Also Ali')];
  const decide = async (row, decision, more = []) => {
    await changeReports(repository, 'x', (rows) => [...rows, row, ...more]);
    const done = await reports.opsReportResolveRoute(req(seller.headers, { id: row.id }, { decision }), ctx);
    assert.equal(done.status, 200, JSON.stringify(done.jsonBody));
  };
  await decide(report('r1', writer.id, reporter.id), 'removed', [report('r1b', writer.id, second.id, 'r1')]);
  assert.equal((await notes(writer.id, 'behaviour_warning')).length, 0, 'one post reported twice is one removal');
  await decide(report('r2', writer.id, reporter.id), 'removed');
  assert.equal((await notes(writer.id, 'behaviour_warning', /taken down/)).length, 1);
  assert.equal((await alerts(writer.id, /removed/)).length, 0);
  await decide(report('r3', writer.id, reporter.id), 'removed');
  assert.equal((await alerts(writer.id, /removed/)).length, 1);
  assert.equal((await notes(reporter.id, 'friendly_tip')).length, 0, 'reports that were right cost nothing');
  for (const id of ['k1', 'k2', 'k3', 'k4']) await decide(report(id, writer.id, reporter.id), 'kept');
  assert.equal((await notes(reporter.id, 'friendly_tip', /reporting/)).length, 1);
  assert.equal((await notes(reporter.id, 'behaviour_warning')).length, 0);
});
await check('a second copied competition photo warns; trying the same one again does not count twice', async () => {
  const [host, painter, copier] = [seller, await member('Real Painter'), await member('Copy Kiran')];
  const contest = async (title) => {
    resetRateLimits();
    const made = await social.createPostRoute(req(host.headers, {}, { body: title, storeId: 'usr_demo', contest: { title, rules: 'x', entriesHours: 24, votingHours: 24, judging: 'audience', prizes: [{ amountMinor: 50_000 }] } }), ctx);
    assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
    return { channel: made.jsonBody.post.channelId, id: made.jsonBody.post.id };
  };
  const enter = (who, at, photoUrl) => social.enterContestRoute(req(who.headers, at, { photoUrl, caption: '' }), ctx);
  const rings = (x, y) => (Math.floor(Math.hypot(x - 0.5, y - 0.5) * 12) % 2 ? [20, 160, 60] : [240, 230, 40]);
  const first = await contest('First');
  assert.equal((await enter(painter, first, await upload(rings, painter.id))).status, 201);
  const taken = await upload(rings, copier.id, 60);
  assert.equal((await enter(copier, first, taken)).status, 409);
  assert.equal((await enter(copier, first, taken)).status, 409);
  assert.equal((await notes(copier.id, 'behaviour_warning')).length, 0);
  assert.equal((await enter(copier, await contest('Second'), taken)).jsonBody.error, 'copied_photo');
  assert.equal((await notes(copier.id, 'behaviour_warning', /not your photo/)).length, 1);
});
await check('one buyer three times through one link tells the team; three buyers once each do not', async () => {
  const who = await member('Refer Raj');
  for (const buyerId of ['b1', 'b2', 'b3']) await H.noteHabit(repository, who.id, { kind: 'referral_pair', ref: `o_${buyerId}`, who: buyerId });
  assert.equal((await alerts(who.id, /link/)).length, 0);
  for (const ref of ['o2', 'o3']) await H.noteHabit(repository, who.id, { kind: 'referral_pair', ref, who: 'b1' });
  assert.equal((await alerts(who.id, /link/)).length, 1);
  assert.equal((await repository.listNotifications(who.id, 50)).filter((row) => row.kind === 'behaviour_warning').length, 0, 'they are not told');
});

console.log('reviews');
const rate = async (who, kind, ownerId, stars) => {
  resetRateLimits();
  const done = await S.rateStoreRoute(req(who.headers, { kind, ownerId }, { stars, text: 'As it was for me.' }), ctx);
  assert.ok(done.status < 300, JSON.stringify(done.jsonBody));
};
await check('five low reviews across shops earn one friendly tip, and nothing against them', async () => {
  const who = await member('Harsh Hari');
  const saved = (index, stars, subjectId) => repository.saveStoreReview({ id: `h${index}`, subjectId, authorId: who.id, authorName: 'H', authorHandle: null, rating: stars, body: '', side: 'store', createdAt: ago(40 + index), updatedAt: ago(40) });
  for (const [index, subject] of ['s1', 's2', 's3', 's3'].entries()) await saved(index, 1, `${subject}_${index}`);
  await rate(who, 'artist', artist.id, 2);
  await rate(who, 'artist', artist.id, 1);
  const tips = await notes(who.id, 'friendly_tip', /help other collectors/);
  assert.equal(tips.length, 1, 'once in 90 days');
  assert.doesNotMatch(`${tips[0].title} ${tips[0].body}`, /higher|positive|warning/i, 'fair is asked for, not higher');
  assert.equal((await notes(who.id, 'behaviour_warning')).length, 0);
  assert.equal((await H.habitRows(repository, who.id)).length, 0);
  // One bad shop reviewed five times, or a fair mix, is nobody's habit.
  const now = Date.now();
  const given = (list) => list.map(([subjectId, stars]) => ({ subjectId, stars, at: ago(1) }));
  assert.equal(rules.mostlyHarsh(given([['a', 1], ['a', 1], ['a', 1], ['a', 1], ['b', 1]]), now, DEFAULT_LIMITS), false);
  assert.equal(rules.mostlyHarsh(given([['a', 1], ['b', 1], ['c', 1], ['d', 5], ['e', 4]]), now, DEFAULT_LIMITS), false);
});
await check('three one-star ratings from new accounts tell the team and never the store', async () => {
  const target = await member('Target Tara');
  await studioOf(target, 'Target Studio');
  for (let index = 0; index < 4; index += 1) {
    await rate(await member(`Brand New ${index}`), 'artist', target.id, 1);
    assert.equal((await alerts(target.id, /ratings/)).length, index >= 2 ? 1 : 0);
  }
  assert.equal((await notes(target.id, 'behaviour_warning')).length, 0);
});

console.log('the console');
await check('an operator sees the habit on the account, and the warnings switch stops it all', async () => {
  const detail = await admin.adminUserDetailRoute(req(seller.headers, { id: lotus }), ctx);
  assert.equal(detail.status, 200, JSON.stringify(detail.jsonBody));
  const row = detail.jsonBody.behaviour.find((entry) => entry.kind === 'store_denied_payments');
  assert.equal(row.count, 3);
  assert.equal(row.limit, 3);
  // It waits in the action centre until somebody decides, and is gone after.
  const { opsActionCentreRoute: actionCentreRoute } = await import(new URL('action-centre-routes.js', fns));
  const waiting = async () => (await actionCentreRoute(req(seller.headers), ctx)).jsonBody.items.filter((item) => item.id.startsWith('habit:') && item.link === `users/${lotus}`).length;
  assert.equal(await waiting(), 1, 'two alerts about one account are one thing to do');
  // The Warnings screen lists the same, and what people were sent.
  const centre = await import(new URL('action-centre-routes.js', fns));
  const screen = async (who = seller) => centre.opsWarningsRoute(req(who.headers), ctx);
  assert.equal((await screen(buyer)).status, 403, 'operators only');
  const shown = (await screen()).jsonBody;
  assert.equal(shown.waiting.filter((item) => item.link === `users/${lotus}`).length, 1);
  const told = shown.sent.find((entry) => entry.userId === lotus && /payments denied/.test(entry.title));
  assert.match(told.body, /different customers/);
  assert.ok(told.name && told.name !== 'Deleted account');
  // One with nothing in it is closed without a decision; a crossed limit is not.
  const calm = await member('Calm Alert');
  await H.noteHabit(repository, calm.id, { kind: 'portfolio_copies', ref: 'one' });
  const open = async () => (await screen()).jsonBody.waiting.find((item) => item.link === `users/${calm.id}`);
  const alertId = (await open()).id.slice('habit:'.length);
  assert.equal((await centre.opsInboxDoneRoute(req(buyer.headers, {}, { id: alertId }), ctx)).status, 403);
  assert.equal((await centre.opsInboxDoneRoute(req(seller.headers, {}, { id: 'nope' }), ctx)).status, 404);
  assert.equal((await centre.opsInboxDoneRoute(req(seller.headers, {}, { id: alertId }), ctx)).status, 200);
  assert.equal(await open(), undefined);
  assert.equal((await admin.adminBehaviourReviewRoute(req(seller.headers, { id: lotus }, { decision: 'none' }), ctx)).status, 200);
  assert.equal(await waiting(), 0);
  const { loadPricing, savePricing } = await from('api/src/billing.js');
  const pricing = await loadPricing(repository);
  const turn = (enabled) => savePricing(repository, { ...pricing, behaviour: { ...pricing.behaviour, enabled } }, 'x');
  await turn(false);
  await H.noteHabit(repository, 'usr_kaiju', { kind: 'copied_photos', ref: 'x' });
  assert.equal((await H.habitRows(repository, 'usr_kaiju')).length, 0);
  await turn(true);
  await H.noteHabit(repository, 'usr_kaiju', { kind: 'copied_photos', ref: 'x' });
  assert.equal((await H.habitRows(repository, 'usr_kaiju')).length, 1);
  await H.eraseHabits(repository, lotus);
  assert.equal((await H.habitRows(repository, lotus)).length, 0);
});

await check('an operator changes the limits, and the next one counts by them; the public never sees them', async () => {
  const save = (body, who = seller) => billing.opsSavePricingRoute(req(who.headers, {}, body), ctx);
  const read = async () => (await billing.opsPricingRoute(req(seller.headers), ctx)).jsonBody;
  const before = await read();
  assert.deepEqual(before.limits, DEFAULT_LIMITS);
  assert.equal((await save({ limits: { tipMinReviews: 9 } }, buyer)).status, 403, 'operators only');
  assert.match((await save({ limits: { orderDueDays: 99 } })).jsonBody.message, /0 to 14 days/);
  assert.match((await save({ limits: { habits: { spam: { warnAt: 2.5 } } } })).jsonBody.message, /too fast/);
  assert.deepEqual((await read()).limits, DEFAULT_LIMITS, 'a refused change changes nothing');

  assert.equal((await save({ behaviour: { fakeClaims: 7 } })).status, 200);
  const done = await save({ limits: { orderDueDays: 5, billTellPct: 0, habits: { copied_photos: { warnAt: 1, alertAt: 4 }, spam: { warnAt: 0 } } } });
  assert.equal(done.status, 200, JSON.stringify(done.jsonBody));
  const { limits, behaviour, fees } = await read();
  assert.deepEqual(limits.habits.copied_photos, { days: 90, warnAt: 1, alertAt: null }, 'the rest stays, and a kind the team is never told of stays so');
  assert.equal(limits.workDueDays, 3);
  assert.equal(behaviour.fakeClaims, 7, 'saving one part leaves the other');
  assert.deepEqual(fees, before.fees);
  assert.equal('limits' in (await billing.pricingRoute(req({}), ctx)).jsonBody, false);

  const who = await member('New Limits');
  await H.noteHabit(repository, who.id, { kind: 'copied_photos', ref: 'one' });
  assert.equal((await notes(who.id, 'behaviour_warning')).length, 1, 'the first one warns now');
  for (let burst = 0; burst < 4; burst += 1) await H.noteHabit(repository, who.id, { kind: 'spam', ref: `s${burst}` });
  assert.equal((await notes(who.id, 'behaviour_warning')).length, 1, 'zero is off');
  await order('early', { placedAt: ago(6.5), createdAt: ago(6.5), deliveryEta: { minDays: 5, maxDays: 10 } });
  await D.sweepDueOrders(repository);
  assert.equal((await notes(seller.id, 'order_due', /early/)).length, 1, 'four days ahead is inside five');
  const quiet = await bill(who, await book(who), 9);
  assert.equal(quiet.request.bill.overPct, null, 'the customer line is off');
});

console.log(`\n${passed} checks passed`);
