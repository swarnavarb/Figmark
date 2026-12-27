/**
 * An artist cancelling an order that was already paid for: the money is owed
 * back, sent with proof to where the customer asked, and answered by them -
 * and nothing about the cancelled order still counts as a sale.
 */
import assert from 'node:assert/strict';
import {
  O, fns, dist, repository, ctx, req, call, good, check, seller, newBuyer as anyBuyer, signIn, changeUser, changeOrder, order, listing, paidOrder, passed,
} from './race-kit.mjs';

const W = await import(new URL('service-work-routes.js', fns));
const ST = await import(new URL('store-routes.js', fns));
const PR = await import(new URL('profile-routes.js', fns));
const proofs = await import(new URL('proof-routes.js', fns));
const D = await import(new URL('dispute-routes.js', fns));
const { sweepStudioRefunds } = await import(new URL('api/src/deadlines.js', dist));
const { behaviourFor, sweepOverdueRefunds } = await import(new URL('api/src/behaviour-watch.js', dist));
const { requestFeeLine } = await import(new URL('api/src/billing.js', dist));
const { serviceRecord } = await import(new URL('api/src/service-record.js', dist));
const { insightsOf } = await import(new URL('shared/service-insights.js', dist));
const { needsStore, requestActions } = await import(new URL('shared/service-work.js', dist));
const { getPhotoStore } = await import(new URL('api/src/storage/index.js', dist));

// The demo shop is also an operator on a test server, and staff may see any proof: here it is only a shop.
const { config } = await import(new URL('api/src/config.js', dist));
config.adminEmails = ['ops@lotusfreight.example'];

const photos = await getPhotoStore();
const shot = async (by) => (await photos.upload(new Uint8Array(Buffer.from('PNG')), 'image/png', by.id)).url;
const owner = (await repository.listServiceStoreOwners('artist'))[0];
const artist = await signIn(owner.email);
const key = `artist:${owner.id}`;
const fresh = () => repository.getUserById(owner.id);
await changeUser(owner.id, { artistProfile: { ...owner.artistProfile, payment: owner.artistProfile.payment ?? { upiId: 'a@okaxis' } } });
const address = { name: 'Meera', phone: '+919876543210', line: '12 Test Road, Flat 3', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' };
// The kit's buyers have already said where refunds go; these start without.
const newBuyer = async () => { const buyer = await anyBuyer(); await changeUser(buyer.id, { reversalDetails: null }); return buyer; };
const act = (who, id, body) => W.requestActRoute(req({ headers: who.headers, params: { kind: 'artist', ownerId: owner.id, id }, body }), ctx);
const view = async (who, id) => good(W.requestRoute(req({ headers: who.headers, params: { kind: 'artist', ownerId: owner.id, id } }), ctx));
const doc = (id) => repository.getServiceWork(key, id);
const details = (who) => good(PR.saveReversalDetailsRoute(req({ headers: who.headers, body: { method: 'UPI', identifier: 'meera@okaxis', accountName: 'Meera' } }), ctx));
const news = async (who, kind) => (await repository.listNotifications(who.id, 200)).filter((note) => !kind || note.kind === kind);
const statusOf = async (answer) => (await answer).status;
const codeOf = async (answer) => (await answer).jsonBody.error;
const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString();

let made = 0;
const buyPiece = async (buyer) => {
  const piece = { id: `pc_back_${made += 1}`, url: '/api/photos/p.jpg', title: 'Painting', caption: '', availability: 'ready', priceMinor: 500_000, heldFor: null, soldAt: null };
  const now = await fresh();
  await changeUser(owner.id, { artistProfile: { ...now.artistProfile, portfolio: [piece, ...(now.artistProfile.portfolio ?? [])] } });
  const { request } = await good(W.buyPieceRoute(req({ headers: buyer.headers, params: { ownerId: owner.id, pieceId: piece.id }, body: {} }), ctx));
  return { id: request.id, piece: async () => (await fresh()).artistProfile.portfolio.find((row) => row.id === piece.id), pieceId: piece.id };
};
const paid = async (buyer, extra = {}) => {
  const bought = await buyPiece(buyer);
  await good(act(buyer, bought.id, { action: 'pay', address, screenshotUrl: await shot(buyer), ...extra }));
  await good(act(artist, bought.id, { action: 'confirm_payment' }));
  return bought;
};
const cancel = { action: 'decline', note: 'It got damaged', restock: true };

console.log('Cancelling something paid for');
await check('the money goes back with proof, to where the customer said, and they answer for it', 1, async () => {
  const [buyer, stranger] = [await newBuyer(), await newBuyer()];
  const { id, piece } = await paid(buyer);
  assert.ok((await piece()).soldAt, 'sold');
  assert.equal(await statusOf(act(buyer, id, cancel)), 409, 'the customer cannot');
  assert.equal(await statusOf(act(buyer, id, { action: 'cancel' })), 409);
  assert.equal(await codeOf(act(artist, id, { ...cancel, restock: undefined })), 'choose_stock');
  assert.equal(await codeOf(act(artist, id, { ...cancel, note: '' })), 'no_reason');
  await good(act(artist, id, cancel));
  const after = await doc(id);
  assert.deepEqual([after.status, after.refund.amountMinor, after.refund.sentAt], ['cancelled', 500_000, null]);
  assert.deepEqual([(await piece()).soldAt, (await piece()).heldFor, (await piece()).availability], [null, null, 'ready'], 'back on sale');
  assert.ok((await news(buyer, 'reversal_details_needed')).length === 1, 'asked where to send it');

  const proof = await shot(artist);
  assert.equal(await codeOf(act(artist, id, { action: 'send_refund', screenshotUrl: proof })), 'buyer_details_missing');
  assert.equal(await codeOf(act(artist, id, { action: 'ask_details' })), 'asked_already', 'no nagging');
  assert.equal((await view(buyer, id)).needsRefundDetails, true);
  assert.equal((await view(artist, id)).refundTo, null);
  await details(buyer);
  assert.ok((await news(artist, 'reversal_details_updated')).length >= 1, 'the artist hears they can send it');
  assert.equal((await view(artist, id)).refundTo.identifier, 'meera@okaxis');
  assert.equal((await view(buyer, id)).refundTo, null, 'only the artist is handed it');

  assert.equal(await codeOf(act(artist, id, { action: 'send_refund' })), 'no_screenshot');
  assert.equal(await statusOf(act(buyer, id, { action: 'refund_answer', received: true })), 409, 'nothing sent yet');
  assert.equal(await statusOf(act(buyer, id, { action: 'send_refund', screenshotUrl: proof })), 409);
  await good(act(artist, id, { action: 'send_refund', screenshotUrl: proof, reference: 'UTR1' }));
  assert.equal(await statusOf(act(artist, id, { action: 'send_refund', screenshotUrl: await shot(artist) })), 409, 'not twice');
  assert.equal((await view(artist, id)).refundTo, null, 'nor kept once it is sent');
  const name = (await doc(id)).refund.screenshotUrl.split('/').pop();
  const see = (who) => proofs.proofRoute(req({ method: 'GET', headers: who.headers, params: { name } }), ctx).then((answer) => answer.status);
  assert.deepEqual([await see(buyer), await see(artist), await see(stranger)], [200, 200, 404], 'the proof is theirs alone');

  assert.equal(await codeOf(act(buyer, id, { action: 'refund_answer' })), 'invalid_request');
  await good(act(buyer, id, { action: 'refund_answer', received: false }));
  assert.equal(await statusOf(act(buyer, id, { action: 'refund_answer', received: false })), 409, 'said once is enough');
  assert.equal(await statusOf(D.raiseSubjectDisputeRoute(req({ headers: buyer.headers, body: {
    subject: { type: 'parcel', id, parentId: key }, reasonCode: 'other', reason: 'They say they refunded me and nothing has come.' } }), ctx)), 201, 'and it can be disputed');
  await good(act(artist, id, { action: 'send_refund', screenshotUrl: await shot(artist), reference: 'UTR2' }));
  await good(act(buyer, id, { action: 'refund_answer', received: true }));
  assert.deepEqual(requestActions(await doc(id), 'customer'), []);
  assert.deepEqual(requestActions(await doc(id), 'store'), []);
  const wallet = await good(O.myRefundsRoute(req({ method: 'GET', headers: buyer.headers }), ctx));
  assert.deepEqual(wallet.studioRefunds.map((row) => [row.id, row.refund.answer]), [[id, 'received']]);
  // It can be bought again, and the old order has no say over it any more.
  const next = await newBuyer();
  await good(W.buyPieceRoute(req({ headers: next.headers, params: { ownerId: owner.id, pieceId: (await piece()).id }, body: {} }), ctx));
});

await check('store credit goes back at once, and only the money is owed', 1, async () => {
  const buyer = await newBuyer();
  await details(buyer);
  await changeUser(buyer.id, { storeCredits: [{ id: 'sc1', storeId: key, amountMinor: 200_000, spentMinor: 0, spends: [], reason: 'x', createdAt: daysAgo(1), expiresAt: null }] });
  const spent = async () => (await repository.getUserById(buyer.id)).storeCredits[0].spentMinor;
  const { id, piece } = await buyPiece(buyer);
  // Two parts: the first takes the credit, the second is all money.
  await good(act(buyer, id, { action: 'pay', address, amountMinor: 300_000, screenshotUrl: await shot(buyer) }));
  assert.equal(await statusOf(act(artist, id, cancel)), 409, 'not while a payment waits on an answer');
  await good(act(artist, id, { action: 'confirm_payment' }));
  assert.equal(await spent(), 200_000);
  await good(act(artist, id, { ...cancel, restock: false }));
  const { refund } = await doc(id);
  assert.deepEqual([refund.amountMinor, refund.creditMinor, await spent()], [100_000, 200_000, 0]);
  assert.equal((await piece()).availability, 'unavailable', 'and kept off sale');

  const second = await newBuyer();
  await changeUser(second.id, { storeCredits: [{ id: 'sc2', storeId: key, amountMinor: 500_000, spentMinor: 0, spends: [], reason: 'x', createdAt: daysAgo(1), expiresAt: null }] });
  const all = await paid(second, { screenshotUrl: undefined });
  await good(act(artist, all.id, cancel));
  const done = await doc(all.id);
  assert.equal(done.refund.amountMinor, 0);
  assert.deepEqual(requestActions(done, 'store'), [], 'nothing to send');
  assert.equal((await news(second, 'reversal_details_needed')).length, 0, 'nor to ask about');
});

await check('a customer’s own piece goes home before the order can be closed', 1, async () => {
  const buyer = await newBuyer();
  const at = new Date().toISOString();
  const payment = { amountMinor: 80_000, reference: 'U', screenshotUrl: null, claimedAt: at, confirmedAt: at, confirmedBy: owner.id };
  const put = async (status, more = {}) => {
    const id = `req_home_${made += 1}`;
    await repository.saveServiceWork({
      id, type: 'request', storeId: key, kind: 'artist', ownerId: owner.id, storeName: 'Studio', storeSlug: 's', number: `AR-H${made}`, origin: 'form',
      subject: { id: 'x', label: 'Repaint' }, option: null, customerId: buyer.id, customerName: 'Meera', customerHandle: null, fields: [], answers: {}, title: '',
      description: '', plan: null, estimateMinor: 80_000, chargeableKg: null, quoteMinor: 80_000, quoteNote: '', turnaroundDays: 5, status, assigneeId: null,
      assigneeName: null, payment, tracking: null, review: null, history: [], createdAt: at, updatedAt: at, ...more,
    });
    return id;
  };
  const held = await put('in_progress');
  assert.equal(await codeOf(act(artist, held, { action: 'decline', note: 'Hand injury' })), 'no_awb');
  assert.equal((await doc(held)).status, 'in_progress');
  await good(act(artist, held, { action: 'decline', note: 'Hand injury', courier: 'DTDC', awb: 'BACK1' }));
  assert.deepEqual([(await doc(held)).tracking.awb, (await doc(held)).refund.amountMinor], ['BACK1', 80_000]);
  const waiting = await put('paid');
  await good(act(artist, waiting, { action: 'decline', note: 'Fully booked' }));
  assert.ok((await news(buyer, 'service_store')).some((note) => /Do not send your piece/.test(note.body)));
  // Once it has been sent out, there is nothing to call off.
  assert.equal(await statusOf(act(artist, await put('shipped'), { action: 'decline', note: 'Too late now' })), 409);
  // A forwarder's paid job is not an artist's to cancel, and works as before.
  const parcel = { ...(await doc(waiting)), kind: 'forwarder', status: 'paid', refund: null };
  assert.ok(!requestActions(parcel, 'store').includes('decline'));
  assert.ok(!requestActions({ ...parcel, status: 'accepted', payment: null }, 'store').includes('decline'));
});

await check('two people on the team cancelling at once owe it back once', 6, async () => {
  const buyer = await newBuyer();
  await details(buyer);
  const { id } = await paid(buyer);
  const results = await Promise.all([statusOf(act(artist, id, cancel)), statusOf(act(artist, id, { ...cancel, restock: false })), statusOf(act(artist, id, cancel))]);
  assert.equal(results.filter((status) => status === 200).length, 1, String(results));
  assert.equal((await doc(id)).refund.amountMinor, 500_000);
  const proof = [await shot(artist), await shot(artist)];
  const sends = await Promise.all(proof.map((url) => statusOf(act(artist, id, { action: 'send_refund', screenshotUrl: url }))));
  assert.equal(sends.filter((status) => status === 200).length, 1, String(sends));
});

console.log('What it leaves behind');
await check('a cancelled sale is not income, a sale or a fee, and marks reliability', 1, async () => {
  const buyer = await newBuyer();
  const before = await serviceRecord(repository, await fresh(), 'artist');
  const { id } = await paid(buyer);
  await repository.saveServiceWork({ ...(await doc(id)), feeTerms: { kind: 'artist', bps: 500, minMinor: 0, capMinor: null } });
  const row = await doc(id);
  assert.equal((await serviceRecord(repository, await fresh(), 'artist')).facts.piecesSold, before.facts.piecesSold + 1);
  const earned = insightsOf([row]).money.confirmedMinor;
  assert.equal(earned, 500_000);
  await good(act(artist, id, cancel));
  assert.equal(insightsOf([await doc(id)]).money.confirmedMinor, 0);
  assert.equal(requestFeeLine(await doc(id)), null);
  const after = await serviceRecord(repository, await fresh(), 'artist');
  assert.equal(after.facts.piecesSold, before.facts.piecesSold, 'no quest progress from it');
  assert.ok(after.facts.reliability < 100);
  // Being able to cancel is not a thing to do.
  assert.equal(needsStore(['decline', 'assign']), false);
  assert.equal(needsStore(['send_refund', 'ask_details']), true);
  assert.equal(needsStore(['quote', 'decline']), true);
});

await check('an unsent refund is reminded about, then warned about, and sending it clears that', 1, async () => {
  const buyer = await newBuyer();
  await details(buyer);
  // Everything the checks above left owing is settled first.
  for (const row of await repository.listRequestsOwingRefund(owner.id)) await repository.saveServiceWork({ ...row, refund: { ...row.refund, sentAt: daysAgo(0) } });
  const { id } = await paid(buyer);
  await good(act(artist, id, cancel));
  const owing = async (days) => { const row = await doc(id); await repository.saveServiceWork({ ...row, refund: { ...row.refund, startedAt: daysAgo(days) } }); };
  const count = async () => (await behaviourFor(repository, owner.id)).counts.unreturned_refunds;
  await owing(6);
  assert.equal(await sweepStudioRefunds(repository), 1);
  assert.equal(await sweepStudioRefunds(repository), 0, 'once a stage');
  assert.ok((await news(artist, 'refund_due')).some((note) => note.link.includes(id)));
  assert.equal(await count(), 0);
  await sweepOverdueRefunds(repository);
  await owing(9);
  assert.equal(await count(), 1);
  await sweepOverdueRefunds(repository);
  const warning = (await news(artist, 'behaviour_warning'))[0];
  assert.ok(warning && warning.link.startsWith(`/services/store/artist/${owner.id}`), 'the warning opens the studio');
  assert.equal((await fresh()).behaviour.warnings.length, 1);
  await good(act(artist, id, { action: 'send_refund', screenshotUrl: await shot(artist) }));
  assert.equal(await count(), 0);
  assert.equal((await fresh()).behaviour.warnings.length, 0);
});

console.log('A commission on something bought from a shop');
await check('goes back the same way, and a new one cannot bury the money owed', 1, async () => {
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, await listing());
  const at = new Date().toISOString();
  const job = (more) => ({
    id: 'job_r', artistId: owner.id, artistName: 'Studio', offeringName: 'Repaint', brief: 'x', refUrls: [], status: 'working', quoteMinor: 200_000,
    payments: [{ at, amountMinor: 200_000, method: 'direct', reference: null, confirmedAt: at }], heldMinor: 0, method: 'direct', history: [], photos: [], protectionFeeMinor: 0, ...more,
  });
  const team = (body) => ST.artistActRoute(req({ headers: artist.headers, params: { ownerId: owner.id, orderId: id, kind: 'artist' }, body }), ctx);
  const mine = (body) => call(ST.commissionActRoute, buyer, id, body);
  await changeOrder(id, { artistJob: job({ method: 'protected' }) });
  assert.equal(await statusOf(team({ action: 'decline', note: 'Hand injury', awb: 'B2' })), 409, 'Figmark holds that money');
  await changeOrder(id, { artistJob: job({}) });
  assert.equal(await codeOf(team({ action: 'decline', note: 'Hand injury' })), 'no_awb');
  await good(team({ action: 'decline', note: 'Hand injury', awb: 'B2' }));
  assert.equal((await order(id)).artistJob.refund.amountMinor, 200_000);
  assert.equal((await repository.listCommissionsOwingRefund(owner.id)).length, 1);
  assert.equal(await codeOf(call(ST.commissionRoute, buyer, id, { artistId: owner.id, brief: 'Paint it again please' })), 'refund_owed');
  assert.equal(await codeOf(team({ action: 'send_refund', screenshotUrl: await shot(artist) })), 'buyer_details_missing');
  await details(buyer);
  await good(team({ action: 'send_refund', screenshotUrl: await shot(artist), reference: 'R9' }));
  const name = (await order(id)).artistJob.refund.screenshotUrl.split('/').pop();
  const see = (who) => proofs.proofRoute(req({ method: 'GET', headers: who.headers, params: { name } }), ctx).then((answer) => answer.status);
  assert.deepEqual([await see(buyer), await see(artist), await see(seller)], [200, 200, 404], 'the shop has no part in it');
  await good(mine({ action: 'refund_answer', received: true }));
  assert.equal(await statusOf(mine({ action: 'refund_answer', received: false })), 409, 'an answer that it came is final');
  assert.equal((await order(id)).status, 'confirmed', 'the shop order itself is untouched');
});

console.log(`\n${passed} studio refund checks passed`);
process.exit(0);
