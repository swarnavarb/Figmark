/**
 * Disputes, forums and conversations, when two people act at the same moment.
 *
 * A fee is taken once for one thing, and nothing somebody says or reacts with
 * can undo what somebody else has just decided.
 */
import assert from 'node:assert/strict';
import {
  O, fns, dist, repository, ctx, req, call, good, together, wins, check, later, seller, newBuyer, order, changeOrder, changeUser,
  listing, paidOrder, now, signIn, storesOwn, passed,
} from './race-kit.mjs';

const D = await import(new URL('dispute-routes.js', fns));
const F = await import(new URL('social-routes.js', fns));
const M = await import(new URL('message-routes.js', fns));
const C = await import(new URL('catalog-routes.js', fns));
const S = await import(new URL('store-routes.js', fns));
const W = await import(new URL('want-routes.js', fns));
const { appealBehaviour } = await import(new URL('api/src/behaviour-watch.js', dist));
const { loadLedger } = await import(new URL('api/src/community.js', dist));

const feesBy = async (person, kind) => (await loadLedger(repository)).filter((entry) => entry.payerId === person.id && entry.kind === kind);
const disputeOf = async (id) => (await repository.listDisputesForOrder(id))[0];
const complaint = { reasonCode: 'damaged', topic: 'general', reason: 'The left arm is chipped off.' };
const shipped = async (buyer) => {
  const id = await paidOrder(buyer, await listing());
  const long = new Date(Date.now() - 40 * 86_400_000).toISOString();
  await changeOrder(id, { placedAt: long, status: 'shipped', checkpoints: { dispatched: new Date(Date.now() - 4 * 86_400_000).toISOString() } });
  return id;
};
const disputed = async () => {
  const buyer = await newBuyer();
  const orderId = await shipped(buyer);
  await good(call(O.flagDisputeRoute, buyer, orderId, complaint));
  return { buyer, orderId, id: (await disputeOf(orderId)).id };
};

console.log('One fee for one thing');
await check('a dispute opened twice at once is one dispute and one fee', 4, async (round) => {
  const buyer = await newBuyer();
  const id = await shipped(buyer);
  const statuses = await together(call(O.flagDisputeRoute, buyer, id, complaint), later(round * 5, () => call(O.flagDisputeRoute, buyer, id, complaint)));
  assert.equal(wins(statuses), 1, statuses.join());
  assert.equal((await repository.listDisputesForOrder(id)).length, 1);
  assert.equal((await feesBy(buyer, 'dispute')).length, 1);
  assert.equal((await order(id)).disputeLinks.length, 1);
});
await check('a protected payment disputed from both sides at once freezes once, under the dispute that exists', 4, async () => {
  const buyer = await newBuyer();
  const id = await shipped(buyer);
  const manager = (await repository.listUsersByIds(['usr_escrow_meera']))[0];
  await changeOrder(id, {
    protection: { managerId: manager.id, managerName: 'Meera', feeMinor: 5_000, at: now() },
    hold: { state: 'held', amountMinor: 100_000, disputeId: null, autoReleaseAt: new Date(Date.now() + 9e8).toISOString() },
  });
  const statuses = await together(
    call(D.openDisputeRoute, buyer, id, { reasonCode: 'damaged', reason: 'The left arm is chipped off.' }),
    call(D.openDisputeRoute, seller, id, { reasonCode: 'buyer_unresponsive', reason: 'The buyer is not answering me.' }),
  );
  assert.equal(wins(statuses), 1, statuses.join());
  const [only, ...more] = await repository.listDisputesForOrder(id);
  assert.equal(more.length, 0);
  const after = await order(id);
  assert.equal(after.hold.state, 'disputed');
  assert.equal(after.hold.disputeId, only.id);
  assert.deepEqual(after.disputeLinks.map((link) => link.id), [only.id]);
});
await check('buyer and seller opening one each at once are one dispute', 3, async () => {
  const buyer = await newBuyer();
  const id = await shipped(buyer);
  const before = (await feesBy(seller, 'dispute')).length;
  await together(call(O.flagDisputeRoute, buyer, id, complaint), call(O.flagDisputeRoute, seller, id, { reason: 'The buyer is not answering me.' }));
  assert.equal((await repository.listDisputesForOrder(id)).length, 1);
  assert.equal((await feesBy(buyer, 'dispute')).length + (await feesBy(seller, 'dispute')).length - before, 1);
});
await check('a dispute about a comment raised twice at once is one dispute and one fee', 4, async () => {
  const [buyer, them] = [await newBuyer(), await newBuyer()];
  const item = await listing();
  const said = await repository.addComment({ id: `cmt_d${them.id}`, listingId: item.id, authorId: them.id, authorName: 'Them', body: 'This shop is a scam.', createdAt: now(), updatedAt: now() });
  const raise = () => D.raiseSubjectDisputeRoute(req({ headers: buyer.headers, body: { subject: { type: 'comment', id: said.id, parentId: item.id }, reason: 'They have never bought from me, and the claim is false.' } }), ctx);
  const statuses = await together(raise(), raise());
  assert.equal(wins(statuses), 1, statuses.join());
  assert.equal((await feesBy(buyer, 'dispute')).length, 1);
  assert.equal([...repository.disputes.values()].filter((entry) => entry.raisedBy === buyer.id).length, 1);
});
await check('a paid appeal sent twice at once is charged once', 4, async () => {
  const buyer = await newBuyer();
  await changeUser(buyer.id, { behaviour: { warnings: [{ id: 'w1', kind: 'spam', at: now(), detail: 'x' }], checkedAt: now(), appeals: 1 } });
  await Promise.allSettled([1, 2].map(() => appealBehaviour(repository, buyer.id, 'This was not me, please look again.')));
  assert.equal((await feesBy(buyer, 'appeal')).length, 1);
});
await check('an artist paid twice at once is charged one protection fee', 4, async () => {
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, await listing());
  await changeOrder(id, { artistJob: {
    artistId: 'usr_art_inkwell', artistName: 'Inkwell', brief: 'Repaint, please.', status: 'accepted', offeringName: 'Repaint', quoteMinor: 500_000, payments: [], history: [], createdAt: now(), updatedAt: now(), photos: [],
  } });
  const pay = () => call(S.commissionActRoute, buyer, id, { action: 'pay', method: 'protected' });
  const statuses = await together(pay(), pay());
  assert.equal(wins(statuses), 1, statuses.join());
  assert.equal((await feesBy(buyer, 'protection')).length, 1);
  assert.equal((await order(id)).artistJob.payments.length, 1);
});

console.log('A word does not undo a decision');
await check('a reply sent while the other side settles leaves it settled, with the reply or a refusal', 6, async (round) => {
  const { buyer, id } = await disputed();
  const { dispute } = await good(call(D.offerDisputeRoute, seller, id, { kind: 'refund', amountMinor: 20_000, terms: 'Sorry about the arm.' }));
  const replying = call(D.replyDisputeRoute, buyer, id, { body: 'It really is broken.' });
  const accepting = later(round * 3, () => call(D.acceptDisputeRoute, buyer, id, { offerId: dispute.offer.id }));
  const [, accepted] = await together(replying, accepting);
  const after = await repository.getDisputeById(id);
  if (accepted === 200) assert.equal(after.status, 'resolved', 'the settlement was undone');
  else assert.ok(after.offer, 'refused, and still there to accept');
});
await check('two replies at once are both kept', 4, async () => {
  const { buyer, id } = await disputed();
  assert.deepEqual(await together(
    call(D.replyDisputeRoute, buyer, id, { body: 'Here is what happened.' }), call(D.replyDisputeRoute, seller, id, { body: 'I packed it well.' }),
  ), [200, 200]);
  const said = (await repository.getDisputeById(id)).messages.map((entry) => entry.body);
  assert.ok(said.includes('Here is what happened.') && said.includes('I packed it well.'), said.join(' | '));
});
await check('nobody banned from a forum is let back in by others joining, and every join counts', 4, async (round) => {
  const id = `for_race${round}`;
  const [bad, ...joining] = [await newBuyer(), await newBuyer(), await newBuyer(), await newBuyer()];
  await repository.createForum({
    id, name: `Race ${round}`, description: 'x', createdBy: seller.id, memberIds: [seller.id, bad.id], moderatorIds: [], bannedIds: [], createdAt: now(), updatedAt: now(),
  });
  const statuses = await together(
    F.moderateForumRoute(req({ headers: seller.headers, params: { id }, body: { action: 'ban', user: (await repository.getUserById(bad.id)).username ?? bad.id } }), ctx),
    ...joining.map((person) => call(F.joinForumRoute, person, id, { join: true })),
  );
  assert.deepEqual(statuses, [200, 200, 200, 200]);
  const forum = await repository.getForum(id);
  assert.ok(forum.bannedIds.includes(bad.id) && !forum.memberIds.includes(bad.id), 'the ban was lost');
  for (const person of joining) assert.ok(forum.memberIds.includes(person.id), 'a join was lost');
});
await check('two reactions to one message are both kept', 3, async () => {
  const [one, two] = [await newBuyer(), await newBuyer()];
  const [a, b] = await Promise.all([one, two].map(async (who) => (await repository.getUserById(who.id)).username));
  await good(M.sendMessageRoute(req({ headers: one.headers, params: { handle: b }, body: { body: 'Is it still there?' } }), ctx));
  const [message] = await repository.listMessages([a, b].sort().join('__')).then((found) => (found.length ? found : [...repository.messages.values()].filter((entry) => entry.from.handle === a)));
  const react = (who, handle, kind) => M.reactToMessageRoute(req({ headers: who.headers, params: { handle }, body: { messageId: message.id, kind } }), ctx);
  assert.deepEqual(await together(react(one, b, 'love'), react(two, a, 'fire')), [200, 200]);
  assert.equal(repository.messages.get(message.id).reactions.length, 2);
});
const hunt = async () => {
  const id = `wnt_${(await newBuyer()).id}`;
  await repository.saveWant({
    id, buyerId: seller.id, buyerName: 'Shop', title: 'Rare figure', details: '', photos: [], status: 'open', offerCount: 0, seekerCount: 0,
    expiresAt: new Date(Date.now() + 9 * 86_400_000).toISOString(), createdAt: now(), updatedAt: now(),
  });
  return id;
};
await check('everybody who says "me too" on a want at once is counted, and a double tap counts once', 4, async () => {
  const id = await hunt();
  const people = [await newBuyer(), await newBuyer(), await newBuyer()];
  await together(...people.map((who) => call(W.wantAlsoMeRoute, who, id)), call(W.wantAlsoMeRoute, people[0], id));
  const rows = (await repository.listWantSeekers(id)).length;
  assert.equal((await repository.getWant(id, seller.id)).seekerCount, rows);
  assert.ok(rows === 3 || rows === 2, 'the second tap may arrive late enough to take it back');
  for (const who of people.slice(1)) assert.ok((await repository.listWantSeekers(id)).some((row) => row.userId === who.id));
});
await check('two answers to a want are both counted, and one sent twice is one answer', 4, async () => {
  const id = await hunt();
  const [one, two] = [await newBuyer(), await newBuyer()];
  const answer = (who) => call(W.wantOfferRoute, who, id, { message: 'I have one, boxed.' });
  assert.equal(wins(await together(answer(one), answer(two), answer(one))), 3);
  assert.equal((await repository.listWantOffers(id)).length, 2);
  assert.equal((await repository.getWant(id, seller.id)).offerCount, 2);
});
await check('a want closed while somebody answers stays closed', 6, async (round) => {
  const id = await hunt();
  const [one, two] = [await newBuyer(), await newBuyer()];
  await together(
    call(W.wantOfferRoute, one, id, { message: 'I have one, boxed.' }), call(W.wantAlsoMeRoute, two, id),
    later(round * 3, () => call(W.wantCloseRoute, seller, id)),
  );
  assert.equal((await repository.getWant(id, seller.id)).status, 'closed');
});
await check('two reactions to one listing post are both kept', 4, async () => {
  const [one, two] = [await newBuyer(), await newBuyer()];
  const item = await listing();
  const comment = await repository.addComment({ id: `cmt_${one.id}`, listingId: item.id, authorId: seller.id, authorName: 'Shop', body: 'Just in.', createdAt: now(), updatedAt: now() });
  const react = (who) => C.reactToCommentRoute(req({ headers: who.headers, params: { id: item.id, commentId: comment.id }, body: { kind: 'love' } }), ctx);
  await together(react(one), react(two));
  assert.equal((await repository.listComments(item.id)).find((entry) => entry.id === comment.id).reactions.length, 2);
});

console.log(`\n${passed} community race checks passed`);
process.exit(0);
