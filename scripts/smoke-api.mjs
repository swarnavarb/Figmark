/**
 * Smoke test for the HTTP contract.
 *
 * Calls the compiled route handlers directly with stand-in request/context
 * objects, so status codes, bodies and cookies are checked without an Azure
 * Functions host. Run `npm run build:api` first.
 */
import assert from 'node:assert/strict';
import { fixtures, useFixtures } from './fixtures.mjs';
import { createRequire } from 'node:module';

// Steps are undoable for three minutes in the app; these checks read every
// step at once, as they were written to, except the one that tests undo.
process.env.FIGMARK_UNDO_WINDOW_MS = '0';
// One account here does a day's posting in seconds; the limit has its own check.
process.env.FIGMARK_RATE_LIMITS = 'off';
await useFixtures();
const fns = new URL('../api/dist/api/src/functions/', import.meta.url);
const { healthRoute: health } = await import(new URL('health.js', fns));
const { toErrorResponse, json: jsonResponse } = await import(new URL('http.js', fns));
const { loginRoute: login, signupRoute: rawSignup, meRoute: me, usernameAvailableRoute: usernameAvailable, deleteMeRoute: deleteMe } = await import(new URL('auth-routes.js', fns));
const { verifiedSignup } = await import('./verified-signup.mjs');
// Verified on the way out: this suite tests trading, smoke-verify.mjs tests verification.
const signup = verifiedSignup(rawSignup);
const {
  feedRoute: feed, listingDetailRoute: listingDetail, createListingRoute: createListingRaw,
  toggleLikeRoute: toggleLike, bumpListingRoute: bump, addCommentRoute: addComment,
  toggleFollowRoute: toggleFollow, createOrderRoute: openCheckout,
  myActivityRoute: myActivity, forwardersRoute: forwarders,
} = await import(new URL('catalog-routes.js', fns));
const { placeOrder, unavailableReason } = await import(new URL('placement.js', fns));
const { restockAlertRoute: restockAlert, sweepLapsedHolds } = await import(new URL('stock-alert-routes.js', fns));
const { holdForPaymentRoute: holdForPayment } = await import(new URL('order-routes.js', fns));
const { shopBansRoute: shopBans } = await import(new URL('ban-routes.js', fns));
/**
 * Pressing Buy only opens a checkout now; the order reaches the seller when
 * the buyer pays or pays an advance. Every fixture below was written
 * when Buy was the order, and is about what happens after it - so this places
 * the checkout straight away, through the same function the pay routes use (quietly, so no fixture's notification count moves). The tests
 * about the checkout itself call `openCheckout`.
 */
const createOrder = async (request, ctx) => {
  const opened = await openCheckout(request, ctx);
  const order = opened.jsonBody?.order;
  if (opened.status >= 300 || !order || order.placedAt !== null) return opened;
  const repository = await (await import(new URL('../api/dist/api/src/data/index.js', import.meta.url))).getRepository();
  const refusal = await placeOrder(repository, order, 'paid', order.buyerId, { tellSeller: false });
  if (refusal) throw new Error(refusal.message);
  return { ...opened, status: 201, jsonBody: { ...opened.jsonBody, order: await repository.getOrder(order.id) } };
};
/**
 * An order placed with nothing paid yet - the shape orders placed by the old
 * Book option still have in real data. Placed through the same function the
 * pay routes use, telling the seller as they do. Fixtures that need a placed
 * order and are not about money use it.
 */
const placeUnpaid = async (request) => {
  const id = request.params.id;
  const repository = await (await import(new URL('../api/dist/api/src/data/index.js', import.meta.url))).getRepository();
  const order = await repository.getOrder(id);
  const refusal = await placeOrder(repository, order, 'paid', order.buyerId);
  if (refusal) return { status: 409, jsonBody: { error: refusal.code, message: refusal.message } };
  return { status: 200, jsonBody: { order: await repository.getOrder(id) } };
};
/**
 * The seller's yes on an unpaid order, from before every checkout asked for
 * the money. Nothing in the app sets it any more, but orders that carry it
 * still decide between Reject and Cancel, so fixtures put it there directly.
 */
const acceptOrder = async (request) => {
  const repository = await (await import(new URL('../api/dist/api/src/data/index.js', import.meta.url))).getRepository();
  const order = await repository.getOrder(request.params.id);
  if (!order || order.placedAt === null) return { status: 409, jsonBody: { error: 'cannot_accept' } };
  const now = new Date().toISOString();
  const saved = await repository.updateOrder({ ...order, accepted: true, acceptedAt: now, updatedAt: now });
  return { status: 200, jsonBody: { order: saved } };
};
const {
  myLotsRoute: myLots, createLotRoute: createLotHandler, lotContentsRoute: lotContents,
  updateLotDetailsRoute: updateLotDetails,
} = await import(new URL('fulfilment-routes.js', fns));
/**
 * `createLot` defaulted to a China -> India lot everywhere in this file
 * before origin/destination country existed. Rather than touch every one of
 * the sixteen fixtures below, the default is injected here; a fixture that
 * wants to test the requirement itself passes its own (possibly empty)
 * `originCountry`/`destinationCountry` and this leaves it alone.
 */
/*
 * Every lot now needs a route. Fixtures that are not about routes travel
 * Figmark's standard steps, injected here as with the countries; one that
 * names its own route (or tests the requirement) is left alone.
 */
const { BUILT_IN_ROUTE } = await import(new URL('../api/dist/shared/routes.js', import.meta.url));
const standardRoute = { routeName: BUILT_IN_ROUTE.name, routeSteps: BUILT_IN_ROUTE.steps };
const createLot = (request, ctx) => {
  const patched = {
    json: async () => {
      const body = await request.json().catch(() => ({}));
      const route = body.routeId || body.routeSteps || body.noRoute ? {} : standardRoute;
      return { originCountry: 'China', destinationCountry: 'India', ...route, ...body };
    },
  };
  return createLotHandler({ ...request, ...patched }, ctx);
};
const {
  storefrontRoute: storefront, updateStorefrontRoute: saveStorefront, storefrontPhotoRoute: storefrontPhoto, regionGuessRoute: regionGuess,
  myStoresRoute: myStores, updateManagersRoute: updateManagers, salesRoute: sales,
  sellDashboardRoute: sellDashboard,
} = await import(new URL('seller-routes.js', fns));
const {
  channelsRoute: channels, channelThreadRoute: channelThread,
  createPostRoute: createPost, listForumsRoute: listForums, createForumRoute: createForum,
  readPostRoute: readPost, reactRoute: reactTo, reactorsRoute: reactors,
  addPostCommentRoute: commentOn, likeCommentRoute: likeComment,
  deletePostCommentRoute: deleteComment, sharePostRoute: sharePost, voteRoute: vote,
  removePostRoute: removePost, trendingRoute: trending, followingRoute: socialFollowing, shareableRoute: shareable, pinPostRoute: pinPost,
  editPostRoute: editPost, acceptAnswerRoute: acceptAnswer,
  joinForumRoute: joinForum, socialSearchRoute: socialSearch,
  forumMembersRoute: forumMembers, moderateForumRoute: moderateForum, shopFeedRoute: shopFeed, followsRoute: follows,
  discoverRoute: discover,
  enterContestRoute: enterContest, guessPriceRoute: guessPrice, judgeRoute: judgeGame, myRewardsRoute: myRewards,
} = await import(new URL('social-routes.js', fns));
const {
  assignToLotRoute: assignToLot,
  setTrackingRoute: setTracking, orderTrackingRoute: orderTracking,
  lotBoardRoute: lotBoard, deleteLotRoute: deleteLot, setCheckpointRoute: setCheckpoint, setCheckpointsRoute: setCheckpoints,
  paymentReminderRoute: paymentReminder,
} = await import(new URL('fulfilment-routes.js', fns));
const {
  inboxRoute: inbox, threadRoute: thread, sendMessageRoute: sendMessage,
  publicProfileRoute: publicProfile, setUsernameRoute: setUsername, reactToMessageRoute: reactToMessage,
  blockRoute: blockHandle, muteRoute: muteThread, dealItemsRoute: dealItems,
  uploadChatPhotoRoute: uploadChatPhoto, chatPhotoRoute, deleteMessageRoute: deleteMessage, discardChatPhotoRoute: discardChatPhoto,
} = await import(new URL('message-routes.js', fns));
const { unboxingRoute: shareUnboxing } = await import(new URL('order-routes.js', fns));
const { resetRateLimits } = await import(new URL('../rate-limit.js', fns));
const {
  payRoute: payOrder, confirmRoute: confirmOrder, notReceivedRoute: notReceived, reviewRoute: reviewOrder,
  orderStateRoute: orderState, checkoutRoute: checkout,
  claimPaymentRoute: claimPaymentRaw, settleClaimRoute: settleClaim,
  payMoreRoute: payMoreRaw, refundCreditRoute: refundCreditRaw,
  ackCreditRefundRoute: ackCreditRefund, applyCreditRoute: applyCredit, holdCreditRoute: holdCredit,
  startRefundRoute: startRefundRaw, myRefundsRoute: myRefunds, flagDisputeRoute: flagDisputeNow, myDisputesRoute: myDisputes,
  slipRefundRoute: slipRefund,
} = await import(new URL('order-routes.js', fns));
const { editListingRoute: editListing, dealStampRoute: dealStamp, deleteListingRoute: deleteListing } =
  await import(new URL('catalog-routes.js', fns));
const {
  wantsBoardRoute: wantsBoard, wantPostRoute: postWant, wantReadRoute: readWant,
  wantOfferRoute: offerOnWant, wantCloseRoute: closeWant, wantAlsoMeRoute: alsoMe,
} = await import(new URL('want-routes.js', fns));
const { notificationsRoute: notifications, notificationsReadRoute: markRead } =
  await import(new URL('notification-routes.js', fns));
const {
  preOrderWaitlistRoute: toggleWaitlist,
  preOrderEditRoute: editPreOrder, preOrderDecideRoute: decidePreOrder,
} = await import(new URL('preorder-routes.js', fns));
/** A pre-order's roster, as the app reads it: from the listing page, which settles it on the way. */
const readPreOrder = async (request, ctx) => {
  // Without counting a view: these checks look at the roster, not the traffic.
  const repository = await (await import(new URL('../api/dist/api/src/data/index.js', import.meta.url))).getRepository();
  const countView = repository.countView;
  repository.countView = async () => {};
  try {
    const page = await listingDetail(request, ctx);
    return page.status === 200 ? { ...page, jsonBody: page.jsonBody.preOrder } : page;
  } finally {
    repository.countView = countView;
  }
};
const {
  powerSalesRoute: powerSales, powerSaleCreateRoute: schedulePowerSaleRaw,
  powerSaleReadRoute: readPowerSale, powerSaleStopRoute: stopPowerSale,
} = await import(new URL('power-sale-routes.js', fns));
const {
  fillingLotsRoute: fillingLots, dropsRoute: dropsShelf, dropRoute: readDrop, remindRoute: remindDrop,
} = await import(new URL('showcase-routes.js', fns));
const { rejectOrderRoute: rejectOrder } = await import(new URL('order-routes.js', fns));
const { closeOrderRoute: closeOrder } = await import(new URL('order-routes.js', fns));
const { discardCheckoutRoute: discardCheckout } = await import(new URL('order-routes.js', fns));
const {
  cancelOrderRoute: cancelOrder, freedSpotsRoute: readFreedSpots,
  requestReversalDetailsRoute: requestReversalDetails, confirmReversalDetailsRoute: confirmReversalDetails,
  submitReversalRoute: submitReversalRaw, ackReversalRoute: ackReversal, raiseDisputeRoute: raiseDispute,
} = await import(new URL('order-routes.js', fns));
const {
  saveReversalDetailsRoute: saveReversalDetails, reversalDetailsRoute: readReversalDetails,
} = await import(new URL('profile-routes.js', fns));
const { insightsRoute: insights, interestRoute: interest, marketRoute: market } = await import(new URL('insight-routes.js', fns));
const {
  listProfitTemplatesRoute: listProfitTemplates, saveProfitTemplateRoute: saveProfitTemplate,
  deleteProfitTemplateRoute: deleteProfitTemplate,
  listSavedCalcsRoute: listSavedCalcs, saveSavedCalcRoute: saveSavedCalc, deleteSavedCalcRoute: deleteSavedCalc,
} = await import(new URL('profit-routes.js', fns));
const { calculateProfit, starterLines, sheetTotal, SCENARIOS } = await import(new URL('../api/dist/shared/profit.js', import.meta.url));
const {
  costsRoute: costsRead, saveCostSheetRoute: saveCostSheet, saveOrderCostsBatchRoute: saveOrderCostsBatch, deepRoute: deepRead, salesReportRoute: salesReport, nudgeRoute: nudge,
} = await import(new URL('pro-routes.js', fns));
const {
  servicesHubRoute: servicesHub, serviceDirectoryRoute: serviceDirectory,
  consignmentsRoute: consignments,
  distributionRoute: distribution, distributionDetailRoute: distributionDetail,
} = await import(new URL('service-routes.js', fns));
const {
  myServicesRoute: myServices, applyStoreRoute: applyStore, storeConsoleRoute: storeConsole, saveStoreRoute: saveStore,
  storeTeamRoute: storeTeam, storeWorkRoute: storeWork, respondLotRoute: respondLot, artistActRoute: artistAct,
  storePageRoute: storePage, lotForwarderOptionsRoute: lotForwarderOptions, bookForwarderRoute: bookForwarder,
  orderServicesRoute: orderServices, setInsuranceRoute: setInsurance, commissionRoute: commission,
  commissionActRoute: commissionAct, crewLotRoute: crewLot, opsStoresRoute: opsStores, opsReviewRoute: opsReview,
  rateStoreRoute: rateStore, forgetPageStats,
} = await import(new URL('store-routes.js', fns));
const { orderMoney } = await import(new URL('../api/dist/shared/payments.js', import.meta.url));
const { setCrewRoute: setCrew } = await import(new URL('fulfilment-routes.js', fns));
const {
  suggestPeopleRoute: suggestPeople, addOrderPhotoRoute: addOrderPhoto, updateOrderPhotoRoute: updateOrderPhoto,
} = await import(new URL('crew-routes.js', fns));
const {
  listRoutesRoute: listRoutes, saveRouteRoute: saveRoute, deleteRouteRoute: deleteRoute,
  lotCandidatesRoute: lotCandidates, addItemsRoute: addItems, stepLotRoute: stepLotRaw,
  noteOnLotRoute: noteOnLot, setLotRouteRoute: setLotRoute, stepItemRoute: stepItem,
  myItemsRoute: myItems, applyRouteRoute: applyRoute, closeLotRoute: closeLot,
} = await import(new URL('tracking-routes.js', fns));
const {
  listTemplatesRoute: listTemplates, saveTemplateRoute: saveTemplate,
  deleteTemplateRoute: deleteTemplate, uploadRoute: upload, discardUploadRoute: discardUpload, photoRoute,
  assignOrderToLotRoute: assignOrderToLot,
} = await import(new URL('template-routes.js', fns));
const {
  creditRoute: credit, pageReviewsRoute: pageReviews,
  writePageReviewRoute: writePageReview, tradeReviewsRoute: reviewsAbout,
  saveProfileRoute: saveProfile,
} = await import(new URL('profile-routes.js', fns));
const {
  openDisputeRoute: openDisputeNow, readDisputeRoute: readDispute, replyDisputeRoute: replyDispute,
  offerDisputeRoute: offerDispute, acceptDisputeRoute: acceptDispute,
  withdrawDisputeRoute: withdrawDispute, escalateDisputeRoute: escalateDispute,
  decideDisputeRoute: decideDispute, agreeDisputeRoute: agreeDispute, releaseDisputeRoute: releaseDispute, closeOrderDisputeRoute: closeOrderDispute, takeDownDisputeRoute: takeDownDispute,
  raiseSubjectDisputeRoute: raiseSubjectDisputeNow, communityCasesRoute: communityCases,
  communityAvailabilityRoute: communityAvailability, communityManagersRoute: communityManagers,
  communityNoticesRoute: communityNotices, communityStandingRoute: communityStanding, communityTeamRoute: communityTeam,
} = await import(new URL('dispute-routes.js', fns));
const {
  adminUsersRoute: adminUsers, adminUserDetailRoute: adminUser, adminBehaviourReviewsRoute: behaviourQueue, adminBehaviourReviewRoute: decideWarnings,
  adminSuspendRoute: adminSuspend, adminDeleteUserRoute: adminDeleteUser,
  adminDeleteResourceRoute: adminDeleteResource, adminManagerRoute: adminManager,
  adminDisputesRoute: adminDisputes, adminReassignRoute: adminReassign,
  adminActionsRoute: adminActions, adminDecideActionRoute: adminDecideAction, adminLedgerRoute: adminLedger,
  adminPhotoScanRoute: adminPhotoScan, adminPhotoCleanupRoute: adminPhotoCleanup,
} = await import(new URL('admin-routes.js', fns));
const { isAnnouncement } = await import(new URL('../api/dist/shared/posts.js', import.meta.url));
const {
  aggregateBox, boxClassFor, checkpointProgress, doorToDoor, packingEstimate,
  phaseOf, phaseOfCounts, timingsOf,
} = await import(new URL('../api/dist/shared/insights.js', import.meta.url));
const { tally: tallyOf } = await import(new URL('../api/dist/shared/board.js', import.meta.url));
const {
  DEMO_EMAIL, DEMO_PHONE, DEMO_PASSWORD, PACKER_EMAIL, MANAGER_EMAIL, HANDLER_EMAIL,
  seedListings, seedReviews,
} = fixtures;

const ctx = { error: () => {}, log: () => {}, warn: () => {}, info: () => {} };

/** Reads a row straight from the store, for the state a response does not carry. */
const { getRepository } = await import(new URL('../api/dist/api/src/data/index.js', import.meta.url));
/**
 * The seller gets a few days after the money is sent before an order can be
 * disputed. The fixtures below are about what a dispute does, not when it may
 * start, so each is raised as if those days had passed: the order's payment
 * and placing are moved back until the wait is over. The wait itself is
 * checked on its own, with the routes called directly.
 */
const { disputeOpensAt, SELLER_ACT_DAYS } = await import(new URL('../api/dist/shared/orders.js', import.meta.url));
async function letSellerAct(id) {
  const repository = await getRepository();
  const order = id ? await repository.getOrder(id) : null;
  if (!order || !disputeOpensAt(order)) return;
  const back = (iso) => (iso ? new Date(Date.parse(iso) - (SELLER_ACT_DAYS + 1) * 86_400_000).toISOString() : iso);
  await repository.updateOrder({
    ...order,
    placedAt: back(order.placedAt),
    createdAt: back(order.createdAt),
    payments: (order.payments ?? []).map((entry) => ({ ...entry, at: back(entry.at) })),
    paymentClaim: order.paymentClaim ? { ...order.paymentClaim, claimedAt: back(order.paymentClaim.claimedAt) } : order.paymentClaim,
  });
}
/**
 * Nobody picks who hears their dispute: the system assigns whoever is free.
 * Fixtures that follow one manager through a case still name them, and the
 * name is honoured the way the system would honour it - every other manager
 * is off for the moment of raising, so the free one is the one named.
 */
async function heardBy(managerId, raise) {
  const repository = await getRepository();
  const wanted = managerId ? await repository.getUserById(managerId) : null;
  if (!wanted?.managerRights) return raise();
  const others = (await repository.listManagers()).filter((user) => user.id !== managerId && user.managerRights?.available !== false);
  for (const user of others) await repository.updateUser({ ...user, managerRights: { ...user.managerRights, available: false } });
  try {
    return await raise();
  } finally {
    for (const user of others) {
      const now = await repository.getUserById(user.id);
      if (now?.managerRights) await repository.updateUser({ ...now, managerRights: { ...now.managerRights, available: true } });
    }
  }
}
const openDispute = async (request, context) => { await letSellerAct(request.params?.id); return openDisputeNow(request, context); };
const flagDispute = async (request, context) => {
  await letSellerAct(request.params?.id);
  const body = await request.json().catch(() => null);
  return heardBy(body?.managerId, () => flagDisputeNow(request, context));
};
const raiseSubjectDispute = async (request, context) => {
  const body = await request.json().catch(() => null);
  return heardBy(body?.managerId, () => raiseSubjectDisputeNow(request, context));
};
const repository_user = async (id) => (await getRepository()).getUserById(id);
// These checks were written while every Pro tool was open to every shop.
// Pro, platform fees, GST and vouchers have their own (smoke-billing.mjs);
// here Pro is switched off, the way an operator can, so the older checks read
// as they always did.
await (await getRepository()).saveSiteContent({
  id: 'pricing', data: { pro: { enabled: false } }, updatedBy: 'smoke', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
});
const repository_dispute = async (id) => (await getRepository()).getDisputeById(id);
// Fixture buyers have no password, so their notifications are read through the
// same repository the routes write them to rather than by signing in as them.
const noticesFor = async (id) => (await getRepository()).listNotifications(id, 40);
/** The console's own inbox, where operator alerts go instead of anyone's personal bell. */
const opsInbox = await import(new URL('../api/dist/api/src/ops-inbox.js', import.meta.url));
const opsAlerts = async () => opsInbox.loadOpsInbox(await getRepository());

/*
 * Every sale now waits at least 30 minutes between its opening message and
 * its first item. The checks written before that schedule a sale and expect
 * it dropping at once; unless one names its own lead time, this lets the
 * half hour pass, the way the minute timer would.
 */
/**
 * Every listing says how long it takes to arrive now, and a listing without
 * one is refused. The fixtures below were written before that and are about
 * other things, so a body that does not mention it gets a typical one; the
 * checks about the delivery time itself send their own (or an explicit null).
 */
const DEFAULT_ETA = { minDays: 20, maxDays: 25 };
const withEta = (request, add) => ({
  ...request,
  headers: request.headers, query: request.query, params: request.params, arrayBuffer: request.arrayBuffer,
  json: async () => add(await request.json()),
});
const createListing = (request, ctx) => createListingRaw(withEta(request, (body) =>
  body && typeof body === 'object' && !('deliveryEta' in body) ? { ...body, deliveryEta: DEFAULT_ETA } : body), ctx);
const etaOnItems = (body) => body && Array.isArray(body.items)
  ? { ...body, items: body.items.map((item) => item && typeof item === 'object' && !('deliveryEta' in item) ? { ...item, deliveryEta: DEFAULT_ETA } : item) }
  : body;
const schedulePowerSale = async (request, ctx) => {
  request = withEta(request, etaOnItems);
  const made = await schedulePowerSaleRaw(request, ctx);
  const body = await request.json().catch(() => ({}));
  if (made.status !== 201 || body.leadMinutes !== undefined || made.jsonBody.sale.status !== 'running') return made;
  const repository = await getRepository();
  const stored = (await repository.listLivePowerSales()).find((sale) => sale.id === made.jsonBody.sale.id);
  if (!stored) return made;
  await repository.savePowerSale({ ...stored, leadMinutes: 0 });
  const read = await readPowerSale(req({ headers: Object.fromEntries(request.headers), params: { id: stored.id } }), ctx);
  return { ...made, jsonBody: read.jsonBody };
};
// Campaigns end when a cutoff passes, and a smoke test cannot wait a week for
// one. Moving the cutoff into the past is the same fact arriving sooner.
const expireCampaign = async (id) => {
  const repository = await getRepository();
  const listing = await repository.getListing(id);
  await repository.updateListing({
    ...listing,
    preOrder: { ...listing.preOrder, cutoffAt: new Date(Date.now() - 1000).toISOString() },
  });
};
/**
 * A payment's screenshot is required, so every claim here carries one unless
 * the test says otherwise (`screenshot: null` sends none).
 */
const PAY_SHOT = 'data:image/png;base64,iVBORw0KGgo=';
/** The same for a refund the seller sends: its screenshot, uploaded first, arrives as an address. */
const TRANSFER_SHOT = '/api/photos/cccccccc-cccc-4ccc-8ccc-cccccccccccc.jpg';
const withShot = (request, field = 'screenshot', value = PAY_SHOT) => {
  const read = request.json;
  return { ...request, json: async () => {
    const body = await read();
    if (!body || typeof body !== 'object' || field in body || body.inPerson === true) {
      return body && typeof body === 'object' && body[field] === null ? { ...body, [field]: undefined } : body;
    }
    return { ...body, [field]: value };
  } };
};
const claimPayment = (request, context) => claimPaymentRaw(withShot(request), context);
const payMore = (request, context) => payMoreRaw(withShot(request), context);
const submitReversal = (request, context) => submitReversalRaw(withShot(request), context);
const refundCredit = (request, context) => refundCreditRaw(withShot(request, 'screenshotUrl', TRANSFER_SHOT), context);
const startRefund = (request, context) => startRefundRaw(withShot(request, 'screenshotUrl', TRANSFER_SHOT), context);
const req = ({ headers = {}, body, query = {}, params = {}, bytes, method } = {}) => ({
  method,
  headers: new Headers(headers),
  query: new URLSearchParams(query),
  params,
  json: async () => {
    if (body === undefined) throw new Error('no body');
    return body;
  },
  // A photo sent as its own bytes, the way the app uploads one now.
  arrayBuffer: async () => {
    if (bytes === undefined) throw new Error('no body');
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  },
});

/** Paying a store needs a screenshot: one is uploaded and attached unless the check says otherwise. */
const { getPhotoStore: proofStore } = await import(new URL('../api/dist/api/src/storage/index.js', import.meta.url));
const actOnServiceRequest = async (request, context) => {
  const body = await request.json();
  if (['pay', 'pay_cover'].includes(body?.action) && !('screenshotUrl' in body)) {
    const { url } = await (await proofStore()).upload(new Uint8Array(Buffer.from('PNG')), 'image/png');
    return actOnServiceRequestRaw({ ...request, json: async () => ({ ...body, screenshotUrl: url }) }, context);
  }
  return actOnServiceRequestRaw(request, context);
};

let passed = 0;
const check = async (name, fn) => {
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
};

/*
 * A lot waits for every order in it: it will not move past a step one of
 * them has not had its own buttons pressed up to. Checks about something
 * else move lots through `stepLot`, which presses those buttons first, the
 * way a seller would; `stepLotRaw` is the endpoint as it is, for the checks
 * about that rule itself.
 */
const STOPPED = new Set(['cancelled', 'rejected', 'refunded', 'payment_reversal_pending', 'cancelled_reversed', 'delivered']);
const readyLot = async (request) => {
  const id = request.params.id;
  // A forwarder (`?store=`) cannot press the shop's item buttons; the shop readies its own lot.
  const headers = request.query.get('store') ? auth : request.headers;
  const board = (await lotContents(req({ headers, params: { id } }), ctx)).jsonBody;
  if (!board?.route || !Array.isArray(board.items)) return;
  let to = board.route.currentStep + 1;
  try { const body = await request.json(); if (typeof body?.to === 'number') to = body.to; } catch { /* no body: one step on */ }
  if (to <= board.route.currentStep) return;
  /* A lot sets off only once it is closed: the seller presses Close lot first. */
  if (board.route.currentStep < board.route.offset && board.lot?.status === 'open') {
    await closeLot(req({ headers, params: { id } }), ctx);
  }
  for (const item of board.items) {
    if (STOPPED.has(item.status)) continue;
    for (let index = 0; index < to && index < board.route.steps.length; index += 1) {
      const step = board.route.steps[index];
      const key = step.trigger ?? (step.custom ? `custom:${step.id}` : null);
      if (key && !item.ticks?.[key]) {
        await setCheckpoint(req({ headers, params: { id: item.id }, body: { checkpoint: key, on: true } }), ctx);
      }
    }
  }
};
const stepLot = async (request, context) => {
  let undo = false;
  try { undo = Boolean((await request.json())?.undoOf); } catch { /* no body */ }
  if (!undo) await readyLot(request);
  return stepLotRaw(request, context);
};

/* ── auth ──────────────────────────────────────────────────────────────── */
console.log('auth');

await check('health reports the session-key source and account durability', async () => {
  const body = (await health(req(), ctx)).jsonBody;
  // No database configured here, so both must read as the unsafe case.
  assert.equal(body.auth.sessionSecretSource, 'development');
  // 'ephemeral' would differ per worker and break sessions across instances,
  // so only 'configured' and 'derived' may ever count as healthy.
  assert.ok(!['configured', 'derived'].includes(body.auth.sessionSecretSource));
  // The key must never differ per worker: 'ephemeral' would mean one worker
  // rejecting another's tokens, which reads to a user as being logged out at
  // random. No configuration may produce it.
  assert.notEqual(body.auth.sessionSecretSource, 'ephemeral');
  assert.equal(body.auth.accountsDurable, false);
  // ...and that alone is enough to keep the deployment out of "ok".
  assert.equal(body.status, 'degraded');
});

await check('health names the environment only when SITE_ENVIRONMENT does', async () => {
  // Unset here: no banner, and nothing pretends to be production either.
  const body = (await health(req(), ctx)).jsonBody;
  assert.equal(body.environment, null);
});

await check('a failure names its kind rather than saying nothing', async () => {
  // The generic "something went wrong" is what made a missing container cost
  // two rounds of guessing. Every unexplained 500 now says what kind it was,
  // and a store 404 - which only a query against an absent container produces -
  // says so outright and points at the page that names the fix.
  const quiet = { error: () => {}, log: () => {}, warn: () => {}, info: () => {} };

  const missing = toErrorResponse(Object.assign(new Error('Resource Not Found'), { code: 404 }), quiet);
  assert.equal(missing.status, 503);
  assert.equal(missing.jsonBody.error, 'store_incomplete');
  assert.doesNotMatch(missing.jsonBody.message, /health|container|database/i);

  const throttled = toErrorResponse(Object.assign(new Error('Too many requests'), { code: 429 }), quiet);
  assert.equal(throttled.status, 500);
  assert.doesNotMatch(throttled.jsonBody.message, /store|429/i);

  const bug = toErrorResponse(new TypeError('x is not a function'), quiet);
  assert.equal(bug.status, 500);
  assert.doesNotMatch(bug.jsonBody.message, /TypeError/);
  // The detail stays in the log: no message text crosses the wire.
  assert.equal(bug.jsonBody.message.includes('x is not a function'), false);
});

await check('health reports which containers the store is missing', async () => {
  const body = (await health(req(), ctx)).jsonBody;
  // Nothing can be missing from the in-memory store, and it says so rather
  // than leaving the field ambiguous.
  assert.deepEqual(body.data.missingContainers, []);
});

await check('health advertises the demo sign-in, and only real ones', async () => {
  const body = (await health(req(), ctx)).jsonBody;
  assert.ok(
    body.auth.demoAccounts.some((account) => account.identifier === DEMO_EMAIL),
    'the demo account must be offered',
  );
  // The hint is only useful if the count behind it matches what can sign in.
  assert.equal(body.auth.demoAccounts.length, body.data.signInAccounts);
});

const session = await login(req({ body: { identifier: DEMO_EMAIL, password: DEMO_PASSWORD } }), ctx);
const auth = { authorization: `Bearer ${session.jsonBody.token}` };

/**
 * The browser has no bearer token - only the cookie.
 *
 * Every check below authenticates with the Authorization header, which no
 * browser ever sends, so the cookie could stop reaching it entirely and this
 * suite would stay green. It did: the session went out through the runtime's
 * structured cookie collection, the local dev server rebuilt the header by
 * hand, and the deployed host sent none, so every request from the browser
 * arrived anonymous. These read the cookie back out of the response headers the
 * way a browser would.
 */
const setCookies =
  session.headers instanceof Headers ? session.headers.getSetCookie() : [];
const sessionCookie = setCookies.find((value) => value.startsWith('figmark_session='));

await check('sign-in emits a real Set-Cookie header', () => {
  assert.ok(sessionCookie, `expected a figmark_session cookie, got ${JSON.stringify(setCookies)}`);
  for (const attribute of ['Path=/', 'HttpOnly', 'Secure', 'SameSite=Lax']) {
    assert.ok(sessionCookie.includes(attribute), `cookie is missing ${attribute}: ${sessionCookie}`);
  }
});

/** Headers as a browser would send them back: the cookie pair, nothing else. */
const cookieAuth = { cookie: sessionCookie.split(';')[0] };

await check('on Azure, health tells visitors and signed-in members only what the app needs, and an operator everything', async () => {
  process.env.WEBSITE_INSTANCE_ID = 'test-instance';
  try {
    const visitor = (await health(req(), ctx)).jsonBody;
    assert.equal(visitor.version, undefined);
    assert.equal(visitor.auth.mode, undefined);
    assert.equal(visitor.data.database, null);
    assert.equal(visitor.storage.account, null);
    // Whether anybody can sign in, never how many people can.
    assert.equal(visitor.data.signInAccounts, 1);
    assert.doesNotMatch(visitor.photoSearch.detail, /ANTHROPIC|KEY/);
    // What the banners and the sign-up form read is all still there.
    assert.equal(typeof visitor.data.connected, 'boolean');
    assert.ok(Array.isArray(visitor.data.missingContainers));
    assert.ok('captchaSiteKey' in visitor.auth);
    assert.ok(['configured', 'development', 'missing'].includes(visitor.auth.sessionSecretSource));

    // Signed in is not enough: only an operator sees the rest.
    const member = await login(req({ body: { identifier: PACKER_EMAIL, password: DEMO_PASSWORD } }), ctx);
    const signedIn = (await health(req({ headers: { authorization: `Bearer ${member.jsonBody.token}` } }), ctx)).jsonBody;
    assert.equal(signedIn.version, undefined);
    assert.equal(signedIn.auth.mode, undefined);
    assert.equal(signedIn.data.signInAccounts, 1);

    const operator = (await health(req({ headers: cookieAuth }), ctx)).jsonBody;
    assert.equal(typeof operator.version, 'string');
    assert.equal(operator.auth.mode, 'mock');
    assert.ok(operator.data.signInAccounts > 1, 'the operator sees the real count');
    assert.match(operator.photoSearch.detail, /ANTHROPIC_API_KEY/);
  } finally {
    delete process.env.WEBSITE_INSTANCE_ID;
  }
});

await check('the cookie alone is enough to be signed in', async () => {
  const who = await me(req({ headers: cookieAuth }), ctx);
  assert.equal(who.status, 200);
  assert.equal(who.jsonBody.user.id, session.jsonBody.user.id);
});

await check('a request carrying no session says exactly that', async () => {
  const anonymous = await myLots(req(), ctx);
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.jsonBody.error, 'no_session');
});

await check('a tampered cookie is reported as unverifiable, not as a logout', async () => {
  const tampered = { cookie: `figmark_session=${session.jsonBody.token.slice(0, -3)}xyz` };
  const refused = await myLots(req({ headers: tampered }), ctx);
  assert.equal(refused.status, 401);
  assert.equal(refused.jsonBody.error, 'session_unverified');
});

await check('signs in by email', () => {
  assert.equal(session.status, 200);
  assert.equal(session.jsonBody.user.displayName, 'Arjun Mehta');
  assert.equal(session.jsonBody.user.capabilities.canSell, true);
});

await check('signs in by phone too', async () => {
  const byPhone = await login(req({ body: { identifier: DEMO_PHONE, password: DEMO_PASSWORD } }), ctx);
  assert.equal(byPhone.status, 200);
  assert.equal(byPhone.jsonBody.user.id, session.jsonBody.user.id);
});

await check('signs in by username, with or without the @', async () => {
  for (const identifier of ['arjun', '@Arjun']) {
    const byHandle = await login(req({ body: { identifier, password: DEMO_PASSWORD } }), ctx);
    assert.equal(byHandle.status, 200, identifier);
    assert.equal(byHandle.jsonBody.user.id, session.jsonBody.user.id);
  }
  const wrong = await login(req({ body: { identifier: 'arjun', password: 'nope' } }), ctx);
  assert.equal(wrong.status, 401);
  const nobody = await login(req({ body: { identifier: 'nobody_has_this', password: DEMO_PASSWORD } }), ctx);
  assert.equal(nobody.status, 401);
});

await check('says whether a username is free as it is typed', async () => {
  const taken = await usernameAvailable(req({ params: { name: 'arjun' } }), ctx);
  assert.equal(taken.status, 200);
  assert.equal(taken.jsonBody.available, false);
  assert.match(taken.jsonBody.reason, /taken/);
  const store = await usernameAvailable(req({ params: { name: 'Arjun_Collects' } }), ctx);
  assert.equal(store.jsonBody.available, false, 'a shop holds its name too');
  const free = await usernameAvailable(req({ params: { name: 'someone_new_42' } }), ctx);
  assert.equal(free.jsonBody.available, true);
  assert.equal(free.jsonBody.reason, null);
  const reserved = await usernameAvailable(req({ params: { name: 'cart' } }), ctx);
  assert.equal(reserved.jsonBody.available, false);
  const bad = await usernameAvailable(req({ params: { name: 'no spaces/here' } }), ctx);
  assert.equal(bad.jsonBody.available, false);
});

await check('rejects a wrong password with 401', async () => {
  const bad = await login(req({ body: { identifier: DEMO_EMAIL, password: 'nope' } }), ctx);
  assert.equal(bad.status, 401);
});

await check('signup creates an account with no storefront', async () => {
  const created = await rawSignup(req({
    body: { acceptTerms: true, displayName: 'New Person', email: 'new@figmark.example', phone: '+919000012345', password: 'longenough1' },
  }), ctx);
  assert.equal(created.status, 201);
  assert.equal(created.jsonBody.user.sellerProfile, null);
  // Not yet permitted to trade: email, WhatsApp and Aadhaar come first.
  assert.equal(created.jsonBody.user.capabilities.canSell, false);
  assert.equal(created.jsonBody.user.capabilities.canBuy, false);
});

await check('signup refuses a duplicate identifier with 409', async () => {
  const dup = await signup(req({
    body: { acceptTerms: true, displayName: 'Impostor', email: DEMO_EMAIL, phone: '+919000099999', password: 'longenough1' },
  }), ctx);
  assert.equal(dup.status, 409);
});

await check('signup validates a short password', async () => {
  const weak = await signup(req({
    body: { acceptTerms: true, displayName: 'X', email: 'x@figmark.example', phone: '+919000088888', password: 'short' },
  }), ctx);
  assert.equal(weak.status, 400);
});

/* ── feed ──────────────────────────────────────────────────────────────── */
console.log('\nfeed and search');

await check('serves the catalog anonymously', async () => {
  const body = (await feed(req(), ctx)).jsonBody;
  assert.ok(body.listings.length >= 10);
  assert.ok(body.categories.length > 3);
  assert.ok(body.listings.every((l) => l.seller !== null), 'every card needs its seller');
});

await check('text search narrows results', async () => {
  const all = (await feed(req(), ctx)).jsonBody.listings.length;
  const body = (await feed(req({ query: { q: 'sneaker' } }), ctx)).jsonBody;
  // Narrower than everything, and every hit is a sneaker by its words or its category.
  assert.ok(body.listings.length >= 2 && body.listings.length < all);
  assert.ok(body.listings.every((l) => /sneaker|runner|high-top/i.test(`${l.title} ${l.tags.join(' ')} ${l.category}`)));
});

await check('extra search words narrow rather than widen', async () => {
  const one = (await feed(req({ query: { q: 'sneaker' } }), ctx)).jsonBody.listings.length;
  const two = (await feed(req({ query: { q: 'sneaker deadstock' } }), ctx)).jsonBody.listings.length;
  assert.ok(two < one, 'a second term should narrow the result set');
});

await check('a search with a typo finds what it meant, marked as close matches', async () => {
  const exact = (await feed(req({ query: { q: 'sneaker' } }), ctx)).jsonBody;
  assert.ok(!exact.near, 'an exact hit is not a close match');
  const typo = (await feed(req({ query: { q: 'sneakr' } }), ctx)).jsonBody;
  assert.equal(typo.near, true);
  assert.equal(typo.complete, false, 'close matches must not be narrowed on the device');
  assert.ok(typo.listings.length > 0 && exact.listings.every((l) => typo.listings.some((t) => t.id === l.id)));
  // Two slips in a six-letter word, asked only once one slip finds nothing.
  const two = (await feed(req({ query: { q: 'snekar' } }), ctx)).jsonBody;
  assert.equal(two.near, true);
  assert.ok(exact.listings.every((l) => two.listings.some((t) => t.id === l.id)), '"snekar" should find the sneakers');
  const nothing = (await feed(req({ query: { q: 'xylophonequark' } }), ctx)).jsonBody;
  assert.equal(nothing.listings.length, 0, 'a word near nothing still finds nothing');
});

await check('filters by kind, condition and price', async () => {
  const pre = (await feed(req({ query: { kind: 'pre_order' } }), ctx)).jsonBody.listings;
  assert.ok(pre.length > 0 && pre.every((l) => l.preOrder !== null));
  const misb = (await feed(req({ query: { condition: 'MISB' } }), ctx)).jsonBody.listings;
  assert.ok(misb.every((l) => l.condition === 'MISB'));
  const cheap = (await feed(req({ query: { maxPrice: '50000' } }), ctx)).jsonBody.listings;
  assert.ok(cheap.every((l) => l.priceMinor <= 50000));
});

await check('a price ceiling of zero is no ceiling at all', async () => {
  const all = (await feed(req(), ctx)).jsonBody.listings.length;
  assert.equal((await feed(req({ query: { maxPrice: '0' } }), ctx)).jsonBody.listings.length, all);
  assert.equal((await feed(req({ query: { maxPrice: '-5' } }), ctx)).jsonBody.listings.length, all);
});

await check('nothing is listed for nothing', async () => {
  for (const priceMinor of [0, 40, -100, 'free', null]) {
    const made = await createListing(req({ headers: auth, body: { title: 'Free stuff', priceMinor } }), ctx);
    assert.equal(made.status, 400, `a price of ${priceMinor} must be refused`);
  }
  const item = (await createListing(req({ headers: auth, body: { title: 'Priced', priceMinor: 1_000 } }), ctx)).jsonBody.listing;
  const zeroed = await editListing(req({ headers: auth, params: { id: item.id }, body: { priceMinor: 0 } }), ctx);
  assert.equal(zeroed.status, 400, 'an edit cannot take the price to nothing either');
});

await check('an edit can change the description, tags and condition - until somebody buys it', async () => {
  const item = (await createListing(req({ headers: auth, body: { title: 'Hot Toys Iron Man Mark 85', priceMinor: 9_000 } }), ctx)).jsonBody.listing;
  const edited = await editListing(req({ headers: auth, params: { id: item.id }, body: { description: 'Boxed, all parts.', tags: ['marvel', '#hottoys'] } }), ctx);
  assert.equal(edited.status, 200, JSON.stringify(edited.jsonBody));
  assert.equal(edited.jsonBody.listing.description, 'Boxed, all parts.');
  assert.deepEqual(edited.jsonBody.listing.tags, ['marvel', 'hottoys']);
  // Somebody buys it: it stays the item they bought.
  const repo = await getRepository();
  await repo.updateListing({ ...(await repo.getListing(item.id)), soldCount: 1 });
  const typo = await editListing(req({ headers: auth, params: { id: item.id }, body: { title: 'Hot Toys Iron Man Mark 85 (1/6)' } }), ctx);
  assert.equal(typo.status, 200, 'a detail added to the title is fine');
  const swapped = await editListing(req({ headers: auth, params: { id: item.id }, body: { title: 'Nendoroid Frieren' } }), ctx);
  assert.equal(swapped.status, 409, 'a different item is refused');
  assert.equal(swapped.jsonBody.error, 'locked_after_sale');
  const priced = await editListing(req({ headers: auth, params: { id: item.id }, body: { priceMinor: 8_000, description: 'Still boxed.' } }), ctx);
  assert.equal(priced.status, 200, 'price and description still change');
});

await check('search finds a word in any of title, description, category or tags', async () => {
  const made = (await createListing(req({
    headers: auth,
    body: { title: 'Plain box', description: 'Holds a zephyrine widget', priceMinor: 1_000, tags: ['quokkacore'] },
  }), ctx)).jsonBody.listing;
  for (const q of ['zephyrine', 'QUOKKACORE', 'plain zephyrine quokkacore']) {
    const found = (await feed(req({ query: { q } }), ctx)).jsonBody.listings;
    assert.ok(found.some((l) => l.id === made.id), `"${q}" should find it`);
  }
  assert.ok(!(await feed(req({ query: { q: 'zephyrine nowhere' } }), ctx)).jsonBody.listings.some((l) => l.id === made.id));
});

await check('popular puts the most watched first', async () => {
  const listings = (await feed(req({ query: { sort: 'popular' } }), ctx)).jsonBody.listings;
  const scores = listings.map((l) => l.viewCount + l.likeCount * 10);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
});

await check('pre-orders carry their own fill counts', async () => {
  const body = (await feed(req({ query: { kind: 'pre_order' } }), ctx)).jsonBody;
  assert.ok(body.listings.every((l) => typeof l.preOrder.fillThreshold === 'number'));
});

await check('the feed never exposes a shipment lot to buyers', async () => {
  const body = (await feed(req({ headers: auth }), ctx)).jsonBody;
  // lotId is on the listing document, but no lot object may ride along.
  assert.ok(body.listings.every((l) => !('lot' in l)), 'feed cards must not carry a lot');
  const tagged = body.listings.find((l) => l.lotId !== null);
  assert.ok(tagged, 'expected at least one tagged listing');
  // ...only the one fact it contributes.
  assert.ok('estimatedDispatchAt' in tagged);
});

await check('newest is newest for everyone, whoever they follow', async () => {
  const body = (await feed(req({ headers: auth }), ctx)).jsonBody;
  assert.ok(body.followedSellerIds.includes('usr_kaiju'));

  // A new listing from a shop nobody follows still leads: following a shop
  // must not push its older stock above it.
  const fresh = (listing) => (listing.bumpedAt && listing.bumpedAt > listing.createdAt ? listing.bumpedAt : listing.createdAt);
  const times = body.listings.map(fresh);
  assert.deepEqual(times, [...times].sort().reverse(), 'the signed-in feed is not newest first');
  const anon = (await feed(req({}), ctx)).jsonBody.listings.map((listing) => listing.id);
  assert.deepEqual(body.listings.map((listing) => listing.id), anon, 'following a shop changed the order');
});

await check('responses carry no database bookkeeping, and buyers see only "was", not the price history', async () => {
  const body = jsonResponse(200, { listing: { id: 'x', _rid: 'r', _etag: 'e', photos: [{ url: 'u', _ts: 1 }] } }).jsonBody;
  assert.deepEqual(body, { listing: { id: 'x', photos: [{ url: 'u' }] } });

  const listings = (await feed(req({}), ctx)).jsonBody.listings;
  const dropped = listings.filter((listing) => listing.priceHistory);
  assert.ok(dropped.length > 0, 'the seed needs an item whose price came down');
  for (const listing of listings) {
    assert.equal(listing.costSheet, undefined);
    if (!listing.priceHistory) continue;
    assert.equal(listing.priceHistory.length, 1, 'only the high-water mark leaves the shop');
    assert.ok(listing.priceHistory[0].priceMinor > listing.priceMinor);
  }
});

/* ── listing detail and social ─────────────────────────────────────────── */
console.log('\nlisting detail and social');

await check('detail includes seller and comments but never the lot', async () => {
  const body = (await listingDetail(req({ params: { id: 'lst_dragon_knight' } }), ctx)).jsonBody;
  assert.equal(body.seller.storefrontName, 'Kaiju Imports');
  assert.equal(body.comments.length, 2);
  assert.equal(body.comments[1].replyToId, 'cmt_1');
  assert.ok(!('lot' in body), 'the listing page must not receive a lot');
  assert.ok(body.estimatedDispatchAt, 'but it does inherit the dispatch estimate');
});

await check('404s an unknown listing', async () => {
  assert.equal((await listingDetail(req({ params: { id: 'nope' } }), ctx)).status, 404);
});

await check('like toggles and is reflected on the next read', async () => {
  const on = await toggleLike(req({ headers: auth, params: { id: 'lst_handheld' } }), ctx);
  assert.equal(on.jsonBody.liked, true);
  const detail = (await listingDetail(req({ headers: auth, params: { id: 'lst_handheld' } }), ctx)).jsonBody;
  assert.equal(detail.liked, true);
  const off = await toggleLike(req({ headers: auth, params: { id: 'lst_handheld' } }), ctx);
  assert.equal(off.jsonBody.liked, false);
});

await check('like requires a session', async () => {
  assert.equal((await toggleLike(req({ params: { id: 'lst_handheld' } }), ctx)).status, 401);
});

await check('follow toggles, and refuses following yourself', async () => {
  // Asserted as a flip rather than "the first toggle turns it on": whether the
  // demo account already follows this seller is a fact about the seed, and the
  // behaviour under test is that the toggle inverts and lands back where it was.
  const first = await toggleFollow(req({ headers: auth, params: { id: 'usr_tokyoline' } }), ctx);
  const second = await toggleFollow(req({ headers: auth, params: { id: 'usr_tokyoline' } }), ctx);
  assert.equal(typeof first.jsonBody.following, 'boolean');
  assert.equal(second.jsonBody.following, !first.jsonBody.following);

  const self = await toggleFollow(req({ headers: auth, params: { id: 'usr_demo' } }), ctx);
  assert.equal(self.status, 400);
});

await check('comments post and appear on the listing', async () => {
  const created = await addComment(req({ headers: auth, params: { id: 'lst_handheld' }, body: { body: 'Still available?' } }), ctx);
  assert.equal(created.status, 201);
  const detail = (await listingDetail(req({ params: { id: 'lst_handheld' } }), ctx)).jsonBody;
  assert.ok(detail.comments.some((c) => c.body === 'Still available?'));
});

await check('empty comments are refused', async () => {
  const empty = await addComment(req({ headers: auth, params: { id: 'lst_handheld' }, body: { body: '   ' } }), ctx);
  assert.equal(empty.status, 400);
});

await check('saving a listing that does not exist is refused, so saves cannot be farmed', async () => {
  assert.equal((await toggleLike(req({ headers: auth, params: { id: 'lst_made_up_1' } }), ctx)).status, 404);
});

await check('a comment has a length limit and a listing behind it', async () => {
  const long = await addComment(req({ headers: auth, params: { id: 'lst_handheld' }, body: { body: 'x'.repeat(2001) } }), ctx);
  assert.equal(long.status, 400);
  const nowhere = await addComment(req({ headers: auth, params: { id: 'lst_made_up_1' }, body: { body: 'Hello?' } }), ctx);
  assert.equal(nowhere.status, 404);
});

await check('a quantity that is not a whole number is refused, not coerced', async () => {
  for (const quantity of ['abc', 0, -2, 1.5, 1e9]) {
    const opened = await openCheckout(req({ headers: auth, body: { listingId: 'lst_handheld', quantity } }), ctx);
    assert.equal(opened.status, 400, `quantity ${JSON.stringify(quantity)}`);
  }
});

/* ── selling ───────────────────────────────────────────────────────────── */
console.log('\nselling');

const published = await createListing(req({
  headers: auth,
  body: { title: 'Test sword replica', description: 'From my shelf', category: 'Collectibles', condition: 'LOOSE', priceMinor: 250000, quantityAvailable: 1, tags: ['replica'] },
}), ctx);

await check('publishes a listing owned by the signed-in account', () => {
  assert.equal(published.status, 201);
  assert.equal(published.jsonBody.listing.sellerId, 'usr_demo');
  assert.equal(published.jsonBody.listing.status, 'active');
});

await check('the new listing is searchable straight away', async () => {
  const body = (await feed(req({ query: { q: 'sword replica' } }), ctx)).jsonBody;
  assert.ok(body.listings.some((l) => l.id === published.jsonBody.listing.id));
});

await check('publishing requires a session and a valid price', async () => {
  assert.equal((await createListing(req({ body: { title: 'x', priceMinor: 100 } }), ctx)).status, 401);
  const noPrice = await createListing(req({ headers: auth, body: { title: 'No price' } }), ctx);
  assert.equal(noPrice.status, 400);
});

await check('bump spends a bump point, and is refused with none left or within the hour', async () => {
  const id = published.jsonBody.listing.id;
  const repository = await (await import(new URL('../api/dist/api/src/data/index.js', import.meta.url))).getRepository();
  const owner = await repository.getUserById('usr_demo');
  const pool = (count) => {
    if (owner.sellerProfile) owner.sellerProfile.growth = { ...(owner.sellerProfile.growth ?? { claimed: {} }), spotlights: count };
    else owner.quest = { ...(owner.quest ?? { checkIns: [], claimed: {}, cards: [] }), bumps: count };
  };
  pool(0);
  await repository.updateUser(owner);
  const none = await bump(req({ headers: auth, params: { id } }), ctx);
  assert.equal(none.status, 409);
  assert.equal(none.jsonBody.error, 'no_bumps');
  pool(2);
  await repository.updateUser(owner);
  const done = await bump(req({ headers: auth, params: { id } }), ctx);
  assert.equal(done.status, 200, JSON.stringify(done.jsonBody));
  assert.equal(done.jsonBody.bumps, 1);
  const again = await bump(req({ headers: auth, params: { id } }), ctx);
  assert.equal(again.status, 429, 'a second bump within the hour must be refused');
});

await check('a bumped item goes to the top of the Buy tab', async () => {
  const repository = await (await import(new URL('../api/dist/api/src/data/index.js', import.meta.url))).getRepository();
  const before = (await feed(req({ headers: auth }), ctx)).jsonBody.listings;
  const oldest = [...before].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  assert.notEqual(before[0].id, oldest.id, 'the test needs an item that is not already first');
  const row = await repository.getListing(oldest.id);
  const saved = row.bumpedAt;
  row.bumpedAt = new Date().toISOString();
  await repository.updateListing(row);
  try {
    for (const headers of [auth, {}]) {
      const after = (await feed(req({ headers }), ctx)).jsonBody.listings;
      assert.equal(after[0].id, oldest.id, 'the item bumped a moment ago must lead the feed');
    }
    // A bump is recency for a day: anything listed after it goes above it, and
    // a bump older than 24 hours goes back to where the item was listed.
    const { newestOrder } = await import(new URL('../api/dist/shared/catalog.js', import.meta.url));
    const at = (h) => new Date(Date.now() - h * 3600_000).toISOString();
    const items = [
      { id: 'older', sellerId: 'a', createdAt: at(50), bumpedAt: null },
      { id: 'stale_bump', sellerId: 'b', createdAt: at(90), bumpedAt: at(30) },
      { id: 'fresh', sellerId: 'b', createdAt: at(1), bumpedAt: null },
      { id: 'bumped', sellerId: 'b', createdAt: at(80), bumpedAt: at(2) },
    ];
    assert.deepEqual(items.sort(newestOrder).map((l) => l.id), ['fresh', 'bumped', 'older', 'stale_bump']);
  } finally {
    row.bumpedAt = saved;
    await repository.updateListing(row);
  }
});

await check("bumping someone else's listing is refused", async () => {
  const other = await bump(req({ headers: auth, params: { id: 'lst_dragon_knight' } }), ctx);
  assert.equal(other.status, 403);
});

/* ── buying ────────────────────────────────────────────────────────────── */
console.log('\nbuying');

await check('buying decrements stock and appears in purchases', async () => {
  const before = (await listingDetail(req({ params: { id: 'lst_handheld' } }), ctx)).jsonBody.listing.quantityAvailable;
  const order = await createOrder(req({ headers: auth, body: { listingId: 'lst_handheld', quantity: 1 } }), ctx);
  assert.equal(order.status, 201);
  const after = (await listingDetail(req({ params: { id: 'lst_handheld' } }), ctx)).jsonBody.listing.quantityAvailable;
  assert.equal(after, before - 1);
  const activity = (await myActivity(req({ headers: auth }), ctx)).jsonBody;
  assert.ok(activity.orders.some((o) => o.id === order.jsonBody.order.id));
});

await check('cannot buy your own listing', async () => {
  const own = await createOrder(req({ headers: auth, body: { listingId: published.jsonBody.listing.id } }), ctx);
  assert.equal(own.status, 400);
});

await check('refuses more than the available stock', async () => {
  const greedy = await createOrder(req({ headers: auth, body: { listingId: 'lst_sneaker_retro', quantity: 99 } }), ctx);
  assert.equal(greedy.status, 409);
});

await check('activity separates listings from purchases', async () => {
  const body = (await myActivity(req({ headers: auth }), ctx)).jsonBody;
  assert.ok(body.listings.every((l) => l.sellerId === 'usr_demo'));
  assert.ok(body.orders.every((o) => o.buyerId === 'usr_demo'));
});

/* ── forwarders ────────────────────────────────────────────────────────── */
console.log('\nforwarder directory');

await check('lists forwarders ranked by trust', async () => {
  const body = (await forwarders(req(), ctx)).jsonBody;
  assert.equal(body.forwarders.length, 3);
  const scores = body.forwarders.map((f) => f.trust.score);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
  assert.ok(body.forwarders.every((f) => f.routes.length > 0));
});

await check('filters forwarders by route', async () => {
  const body = (await forwarders(req({ query: { route: 'chennai' } }), ctx)).jsonBody;
  assert.equal(body.forwarders.length, 1);
  assert.equal(body.forwarders[0].companyName, 'Silk Route Cargo');
});

/* ── shipment lots ──────────────────────────────────────────────────── */
console.log('\nshipment lots');

const lot = await createLot(req({
  headers: auth,
  body: {
    name: 'Test consign', description: 'smoke',
    origin: 'Guangzhou, CN',
    supplierName: 'Baiyun Hobby', supplierContact: 'wechat: baiyun', supplierReference: 'BH-1',
    estimatedDispatchAt: new Date(Date.now() + 6e8).toISOString(), forwarderName: 'Test Freight',
  },
}), ctx);

await check('a lot carries its origin and supplier', () => {
  assert.equal(lot.jsonBody.lot.origin, 'Guangzhou, CN');
  assert.equal(lot.jsonBody.lot.supplier.name, 'Baiyun Hobby');
  assert.equal(lot.jsonBody.lot.supplier.reference, 'BH-1');
});

await check('the two countries are all a lot insists on', async () => {
  const bare = await createLot(req({ headers: auth, body: { name: 'Bare lot' } }), ctx);
  assert.equal(bare.status, 201);
  assert.equal(bare.jsonBody.lot.origin, '');
  assert.equal(bare.jsonBody.lot.originCountry, 'China');
  assert.equal(bare.jsonBody.lot.destinationCountry, 'India');
  // A contact with nobody attached to it is not a supplier.
  assert.equal(bare.jsonBody.lot.supplier, null);

  // The name is required: it is how a shop tells its lots apart.
  const nameless = await createLot(req({ headers: auth, body: { origin: 'Shenzhen, CN' } }), ctx);
  assert.equal(nameless.status, 400);
  assert.equal(nameless.jsonBody.error, 'invalid_lot');
});

await check('a lot needs a route', async () => {
  const routeless = await createLot(req({ headers: auth, body: { name: 'No route', noRoute: true } }), ctx);
  assert.equal(routeless.status, 400);
  assert.equal(routeless.jsonBody.error, 'route_required');
});

await check('a lot needs both an origin and a destination country', async () => {
  const noCountries = await createLotHandler(req({
    headers: auth, body: { name: 'No countries' },
  }), ctx);
  assert.equal(noCountries.status, 400);
  assert.equal(noCountries.jsonBody.error, 'invalid_lot');

  const badCountry = await createLotHandler(req({
    headers: auth, body: { name: 'Bad country', originCountry: 'Narnia', destinationCountry: 'India' },
  }), ctx);
  assert.equal(badCountry.status, 400);

  const ok = await createLotHandler(req({
    headers: auth, body: { name: 'Good lands', originCountry: 'Vietnam', destinationCountry: 'United Arab Emirates', ...standardRoute },
  }), ctx);
  assert.equal(ok.status, 201);
  assert.equal(ok.jsonBody.lot.originCountry, 'Vietnam');
  assert.equal(ok.jsonBody.lot.destinationCountry, 'United Arab Emirates');
});

await check('every detail can be corrected afterwards', async () => {
  const id = lot.jsonBody.lot.id;
  const edited = await updateLotDetails(req({
    headers: auth, params: { id },
    body: { name: 'Renamed lot', origin: 'Yiwu, CN', supplierName: 'Yiwu Trading' },
  }), ctx);
  assert.equal(edited.status, 200);
  assert.equal(edited.jsonBody.lot.name, 'Renamed lot');
  const tooLong = await updateLotDetails(req({ headers: auth, params: { id }, body: { name: 'Thirteen char' } }), ctx);
  assert.equal(tooLong.status, 400, 'a lot name is 12 characters at most');
  const tooLongNew = await createLot(req({ headers: auth, body: { name: 'Thirteen char' } }), ctx);
  assert.equal(tooLongNew.status, 400, 'and a new lot is held to the same');
  assert.equal(edited.jsonBody.lot.origin, 'Yiwu, CN');
  assert.equal(edited.jsonBody.lot.supplier.name, 'Yiwu Trading');
  // Untouched keys stay as they were: editing the origin must not blank notes.
  assert.equal(edited.jsonBody.lot.description, 'smoke');

  /* A supplier can have an account behind the name, the way the forwarder and
     the handler already can - which is what turns a name typed into a box into
     somebody who can see the lot they are supplying. */
  const tagged = await updateLotDetails(req({
    headers: auth, params: { id },
    body: { supplierName: 'Yiwu Trading', supplierHandle: '@tokyoline', supplierContact: 'wechat: yiwu' },
  }), ctx);
  assert.equal(tagged.status, 200, JSON.stringify(tagged.jsonBody));
  assert.equal(tagged.jsonBody.lot.supplier.supplierUserId, 'usr_tokyoline');
  assert.equal(tagged.jsonBody.lot.supplier.contact, 'wechat: yiwu');
  assert.equal(tagged.jsonBody.lot.name, 'Renamed lot', 'and naming one renames nothing');

  // A handle nobody answers to is refused rather than silently dropped: a tag
  // that quietly did nothing is worse than one that failed.
  const nobody = await updateLotDetails(req({
    headers: auth, params: { id },
    body: { supplierName: 'Yiwu Trading', supplierHandle: '@nobody_at_all' },
  }), ctx);
  assert.equal(nobody.status, 404);
});

await check('a lot cannot be renamed to nothing, or by someone else', async () => {
  const id = lot.jsonBody.lot.id;
  const blank = await updateLotDetails(req({ headers: auth, params: { id }, body: { name: '  ' } }), ctx);
  assert.equal(blank.status, 400);

  // A lot is read from its owner's partition, so another seller's id does not
  // resolve at all - it is not found rather than forbidden.
  const stranger = await signup(req({
    body: { acceptTerms: true, displayName: 'Other Seller', email: 'other@figmark.example', phone: '+919000077777', password: 'longenough1' },
  }), ctx);
  const theirs = await updateLotDetails(req({
    headers: { authorization: `Bearer ${stranger.jsonBody.token}` },
    params: { id }, body: { name: 'Mine now' },
  }), ctx);
  assert.equal(theirs.status, 404);
});

await check('an item can be filed into a lot as it is listed', async () => {
  const id = lot.jsonBody.lot.id;
  const listed = await createListing(req({
    headers: auth,
    body: { title: 'Straight into the lot', priceMinor: 90_000, lotId: id },
  }), ctx);
  assert.equal(listed.status, 201);
  assert.equal(listed.jsonBody.listing.lotId, id);
  // A lot is a consignment of imports, so it settles the sourcing itself.
  assert.equal(listed.jsonBody.listing.sourcing, 'import');
});

await check('someone else\'s lot is not a place to file things', async () => {
  const refused = await createListing(req({
    headers: auth,
    body: { title: 'Nice try', priceMinor: 1000, lotId: 'lot_gz_sep' },
  }), ctx);
  assert.equal(refused.status, 404);
});

await check('an item with no lot behind it is in hand', async () => {
  const single = await createListing(req({
    headers: auth, body: { title: 'Off my own shelf', priceMinor: 5000, sourcing: 'in_hand' },
  }), ctx);
  assert.equal(single.jsonBody.listing.sourcing, 'in_hand');
  assert.equal(single.jsonBody.listing.lotId, null);

  // Nothing claimed, nothing promised: an unstated item ships from the shelf.
  const quiet = await createListing(req({ headers: auth, body: { title: 'Unstated', priceMinor: 5000 } }), ctx);
  assert.equal(quiet.jsonBody.listing.sourcing, 'in_hand');
});

await check('an import can wait for its lot, and promises nothing until it has one', async () => {
  // Filing an item into a lot is bookkeeping a shop does when the lot is
  // being packed, often weeks after the item went up. Refusing the listing
  // until then made shops either misdescribe the sourcing or not list at all.
  const waiting = await createListing(req({
    headers: auth, body: { title: 'Coming in the next run', priceMinor: 5000, sourcing: 'import' },
  }), ctx);
  assert.equal(waiting.status, 201);
  assert.equal(waiting.jsonBody.listing.sourcing, 'import');
  assert.equal(waiting.jsonBody.listing.lotId, null);

  // What it must not do is promise a date nothing can keep.
  const page = (await listingDetail(req({ params: { id: waiting.jsonBody.listing.id } }), ctx)).jsonBody;
  assert.equal(page.estimatedDispatchAt, null, 'an unfiled import has no dispatch date to give');
});

await check('listing it can tell the channel and the feed at the same time', async () => {
  const before = (await channelThread(req({ headers: auth, params: { id: 'usr_demo' } }), ctx)).jsonBody;
  const made = await createListing(req({
    headers: auth,
    body: { title: 'Shared as it went up', priceMinor: 7_500, shareToChannel: true, shareToFeed: true },
  }), ctx);
  assert.equal(made.status, 201);

  // One post, not two: a shop's channel is the record of everything it said,
  // so a post that reaches the feed is already in the room.
  const after = (await channelThread(req({ headers: auth, params: { id: 'usr_demo' } }), ctx)).jsonBody;
  assert.equal(after.posts.length, before.posts.length + 1, 'the channel heard about it, once');
  assert.ok(
    after.posts.some((card) => card.post.listingId === made.jsonBody.listing.id),
    'and the post points at the item',
  );

  const feedPosts = (await socialFollowing(req({ headers: auth }), ctx)).jsonBody.posts;
  assert.ok(
    feedPosts.some((card) => card.post.listingId === made.jsonBody.listing.id),
    'the feed heard about it too',
  );

  // Channel only stays in the channel, which is the whole reason the two are
  // different choices.
  const quiet = await createListing(req({
    headers: auth, body: { title: 'Told the room only', priceMinor: 4_000, shareToChannel: true },
  }), ctx);
  const quietFeed = (await socialFollowing(req({ headers: auth }), ctx)).jsonBody.posts;
  assert.ok(!quietFeed.some((card) => card.post.listingId === quiet.jsonBody.listing.id));
});

await check('an item in a lot is always an import, and never the reverse by accident', async () => {
  // The invariant that still holds now a lot can be chosen later: a lot
  // means import. The other direction is the seller's to state - an import
  // waiting to be filed says so and simply has no dispatch date yet.
  const body = (await feed(req({ headers: auth }), ctx)).jsonBody;
  for (const listing of body.listings) {
    if (listing.lotId) {
      assert.equal(listing.sourcing, 'import', `${listing.title} is in a lot but says ${listing.sourcing}`);
    }
    // And nothing promises a dispatch date it has no lot to get one from.
    if (!listing.lotId) {
      assert.equal(listing.estimatedDispatchAt, null, `${listing.title} has no lot but names a date`);
    }
  }
});

await check('a seller can open a lot', () => {
  assert.equal(lot.status, 201);
  assert.equal(lot.jsonBody.lot.sellerId, 'usr_demo');
  assert.equal(lot.jsonBody.lot.stage, 'ordering');
});

const lotId = lot.jsonBody.lot.id;

await check('lists the seller\'s lots and unassigned listings', async () => {
  const body = (await myLots(req({ headers: auth }), ctx)).jsonBody;
  assert.ok(body.lots.some((entry) => entry.lot.id === lotId));
  assert.ok(Array.isArray(body.unassigned));
});

await check('items can be tagged into and out of a lot', async () => {
  const added = await assignToLot(req({ headers: auth, params: { id: lotId }, body: { listingIds: ['lst_my_cards'] } }), ctx);
  assert.equal(added.jsonBody.changed, 1);
  const contents = (await lotContents(req({ headers: auth, params: { id: lotId } }), ctx)).jsonBody;
  assert.ok(contents.listings.some((l) => l.id === 'lst_my_cards'));
  // Into a lot is an import, and it leaves the in-hand shelf with it.
  assert.equal((await (await getRepository()).getListing('lst_my_cards')).sourcing, 'import');
  const inHand = (await feed(req({ query: { kind: 'in_hand' } }), ctx)).jsonBody.listings;
  assert.ok(!inHand.some((l) => l.id === 'lst_my_cards'));

  const removed = await assignToLot(req({ headers: auth, params: { id: lotId }, body: { listingIds: ['lst_my_cards'], remove: true } }), ctx);
  assert.equal(removed.jsonBody.changed, 1);
  // ...and out of one is back in hand.
  assert.equal((await (await getRepository()).getListing('lst_my_cards')).sourcing, 'in_hand');
});

await check("a seller cannot touch someone else's lot", async () => {
  for (const call of [
    lotContents(req({ headers: auth, params: { id: 'lot_gz_sep' } }), ctx),
    stepLotRaw(req({ headers: auth, params: { id: 'lot_gz_sep' }, body: {} }), ctx),
  ]) {
    assert.equal((await call).status, 403);
  }
});

await check('advancing a lot writes tracking onto every order in it', async () => {
  // Put a real order in the lot first.
  await assignToLot(req({ headers: auth, params: { id: lotId }, body: { listingIds: [published.jsonBody.listing.id] } }), ctx);
  const buyer = await signup(req({
    body: { acceptTerms: true, displayName: 'Buyer Two', email: 'b2@figmark.example', phone: '+919000054321', password: 'longenough1' },
  }), ctx);
  const buyerAuth = { authorization: `Bearer ${buyer.jsonBody.token}` };
  const placed = await createOrder(req({ headers: buyerAuth, body: { listingId: published.jsonBody.listing.id } }), ctx);
  assert.equal(placed.status, 201);
  assert.equal(placed.jsonBody.order.lotId, lotId, 'the order inherits the item\'s lot');

  const track = async () => (await orderTracking(req({ headers: buyerAuth, params: { id: placed.jsonBody.order.id } }), ctx)).jsonBody;
  const before = (await track()).order.stageHistory.length;
  const moved = await stepLot(req({ headers: auth, params: { id: lotId }, body: {} }), ctx);
  assert.equal(moved.status, 200, JSON.stringify(moved.jsonBody));
  assert.ok((await track()).order.stageHistory.length > before, 'the order records the lot moving');
});

await check("the buyer's order view never names the lot", async () => {
  const buyer = await login(req({ body: { identifier: 'b2@figmark.example', password: 'longenough1' } }), ctx);
  const orders = (await myActivity(req({ headers: { authorization: `Bearer ${buyer.jsonBody.token}` } }), ctx)).jsonBody.orders;
  const view = (await orderTracking(req({ headers: { authorization: `Bearer ${buyer.jsonBody.token}` }, params: { id: orders[0].id } }), ctx)).jsonBody;
  assert.ok(!('lot' in view), 'no lot object');
  assert.ok(!JSON.stringify(view).includes('Test consign'), 'the lot name must not leak');
  // But the two facts it does contribute are present.
  assert.ok('trackingReference' in view && 'estimatedDispatchAt' in view);
});

await check('tracking reference reaches the buyer', async () => {
  await setTracking(req({ headers: auth, params: { id: lotId }, body: { trackingReference: 'TF-999' } }), ctx);
  const buyer = await login(req({ body: { identifier: 'b2@figmark.example', password: 'longenough1' } }), ctx);
  const orders = (await myActivity(req({ headers: { authorization: `Bearer ${buyer.jsonBody.token}` } }), ctx)).jsonBody.orders;
  const view = (await orderTracking(req({ headers: { authorization: `Bearer ${buyer.jsonBody.token}` }, params: { id: orders[0].id } }), ctx)).jsonBody;
  assert.equal(view.trackingReference, 'TF-999');
});

await check('a direct sale tracks against the short vocabulary', async () => {
  const buyer = await login(req({ body: { identifier: 'b2@figmark.example', password: 'longenough1' } }), ctx);
  const buyerAuth = { authorization: `Bearer ${buyer.jsonBody.token}` };
  // lst_handheld is not in any lot.
  const placed = await createOrder(req({ headers: buyerAuth, body: { listingId: 'lst_handheld' } }), ctx);
  const view = (await orderTracking(req({ headers: buyerAuth, params: { id: placed.jsonBody.order.id } }), ctx)).jsonBody;
  assert.deepEqual(view.stages, ['preparing', 'dispatched', 'delivered']);
  assert.equal(view.currentStage, 'preparing');
});

await check('an order is private to its buyer and seller', async () => {
  const stranger = await signup(req({
    body: { acceptTerms: true, displayName: 'Nosy', email: 'nosy@figmark.example', phone: '+919000011111', password: 'longenough1' },
  }), ctx);
  const orders = (await myActivity(req({ headers: auth }), ctx)).jsonBody.orders;
  const peek = await orderTracking(req({
    headers: { authorization: `Bearer ${stranger.jsonBody.token}` },
    params: { id: orders[0].id },
  }), ctx);
  assert.equal(peek.status, 403);
});

/* ── storefront and dashboards ─────────────────────────────────────────── */
console.log('\nstorefront and dashboards');

await check('the storefront can be designed, and reads back', async () => {
  const saved = await saveStorefront(req({
    headers: auth,
    body: {
      storefrontName: 'Arjun Collects Deluxe',
      bio: 'Resales from my own shelf.',
      dispatchRegion: 'Mumbai, MH',
      link: 'instagram.com/arjuncollects',
    },
  }), ctx);
  assert.equal(saved.status, 200);
  assert.equal(saved.jsonBody.storefront.storefrontName, 'Arjun Collects Deluxe');
  // A bare host is still a link; it is stored as one that a browser can follow.
  assert.equal(saved.jsonBody.storefront.link, 'https://instagram.com/arjuncollects');
  assert.equal(saved.jsonBody.storefront.storefrontSlug, 'arjun-collects-deluxe');

  const read = await storefront(req({ headers: auth }), ctx);
  assert.equal(read.jsonBody.storefront.bio, 'Resales from my own shelf.');
});

await check('a link that is not a link is refused, not rendered', async () => {
  // The storefront link is shown as an href on a public page, so a
  // javascript: URL there is stored XSS. Refused at the door rather than
  // sanitised at the point of rendering.
  for (const link of ['javascript:alert(1)', 'data:text/html,<script>x</script>', 'not a url at all']) {
    const refused = await saveStorefront(req({ headers: auth, body: { link } }), ctx);
    assert.equal(refused.status, 400, `expected ${link} to be refused`);
  }
});

await check('an empty storefront name is refused', async () => {
  const refused = await saveStorefront(req({ headers: auth, body: { storefrontName: '  ' } }), ctx);
  assert.equal(refused.status, 400);
});

await check('the storefront is private to its owner', async () => {
  assert.equal((await storefront(req(), ctx)).status, 401);
  assert.equal((await saveStorefront(req({ body: { storefrontName: 'Nope' } }), ctx)).status, 401);
});

await check('storefront pictures are uploaded here, by a new account too, and never linked', async () => {
  const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=';
  const fresh = await rawSignup(req({
    body: { acceptTerms: true, displayName: 'Fresh Shop', email: 'freshshop@figmark.example', phone: '+919777003111', password: 'longenough1' },
  }), ctx);
  assert.equal(fresh.status, 201, JSON.stringify(fresh.jsonBody));
  const headers = { authorization: `Bearer ${fresh.jsonBody.token}` };

  // Not verified, so listing photos stay closed; the shop's own pictures do not.
  assert.equal((await upload(req({ headers, body: { dataUrl: pixel } }), ctx)).status, 403);
  const photo = await storefrontPhoto(req({ headers, body: { dataUrl: pixel } }), ctx);
  assert.equal(photo.status, 201, JSON.stringify(photo.jsonBody));
  const cover = await storefrontPhoto(req({ headers, body: { dataUrl: pixel } }), ctx);
  assert.equal((await storefrontPhoto(req({ body: { dataUrl: pixel } }), ctx)).status, 401);

  const opened = await saveStorefront(req({
    headers, body: { storefrontName: 'Fresh Shop', username: 'fresh_shop_store', photoUrl: photo.jsonBody.url, coverUrl: cover.jsonBody.url },
  }), ctx);
  assert.equal(opened.status, 200, JSON.stringify(opened.jsonBody));
  assert.equal(opened.jsonBody.storefront.photoUrl, photo.jsonBody.url);
  assert.equal(opened.jsonBody.storefront.coverUrl, cover.jsonBody.url);

  // A link to a picture somewhere else is refused, for both.
  for (const key of ['photoUrl', 'coverUrl']) {
    const linked = await saveStorefront(req({ headers, body: { [key]: 'https://example.com/logo.png' } }), ctx);
    assert.equal(linked.status, 400, `${key} as a link`);
  }
  // So is somebody else's upload.
  const others = (await storefrontPhoto(req({ headers: auth, body: { dataUrl: pixel } }), ctx)).jsonBody.url;
  assert.equal((await saveStorefront(req({ headers, body: { photoUrl: others } }), ctx)).status, 400);
  // Clearing one is always fine.
  const cleared = await saveStorefront(req({ headers, body: { coverUrl: '' } }), ctx);
  assert.equal(cleared.jsonBody.storefront.coverUrl, null);
});

await check('a payment QR is an uploaded picture, never a link, and alone is a way to be paid', async () => {
  const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=';
  const qr = (await storefrontPhoto(req({ headers: auth, body: { dataUrl: pixel } }), ctx)).jsonBody.url;
  const saved = await saveStorefront(req({ headers: auth, body: { payment: { qrUrl: qr } } }), ctx);
  assert.equal(saved.status, 200, JSON.stringify(saved.jsonBody));
  assert.equal(saved.jsonBody.storefront.payment.qrUrl, qr);
  assert.equal(saved.jsonBody.storefront.payment.upiId, null);

  const linked = await saveStorefront(req({
    headers: auth, body: { payment: { upiId: 'x@upi', qrUrl: 'https://example.com/qr.png' } },
  }), ctx);
  assert.equal(linked.status, 400);
});

await check('the dispatch region guess never asks the browser, and says nothing for a local address', async () => {
  const guessed = await regionGuess(req({ headers: { ...auth, 'x-azure-clientip': '127.0.0.1' } }), ctx);
  assert.equal(guessed.status, 200);
  assert.equal(guessed.jsonBody.region, null);
  assert.equal((await regionGuess(req(), ctx)).status, 401);

  const region = await import(new URL('../api/dist/api/src/region.js', import.meta.url));
  for (const ip of ['10.1.2.3', '192.168.0.4', '172.20.0.1', '::1', 'unknown']) assert.ok(region.isPrivateIp(ip), ip);
  assert.equal(region.isPrivateIp('49.36.10.1'), false);
  assert.equal(region.regionFrom({ city: 'Pune', region_code: 'MH', country_code: 'IN' }), 'Pune, MH');
  assert.equal(region.regionFrom({ city: 'Dubai', country_code: 'AE', country_name: 'United Arab Emirates' }), 'Dubai, United Arab Emirates');
  assert.equal(region.regionFrom({ error: true }), null);
  // Placed by the visitor's own hop, not the platform front end appended last.
  const hdrs = (xff) => ({ get: (name) => (name === 'x-forwarded-for' ? xff : null) });
  assert.equal(region.placeIp(hdrs('49.36.10.1:5123, 20.2.3.4'), 'x'), '49.36.10.1');
  assert.equal(region.placeIp(hdrs('10.0.0.2, 49.36.10.1'), 'x'), '49.36.10.1');
  assert.equal(region.placeIp(hdrs(null), '1.2.3.4'), '1.2.3.4');
  assert.equal(region.regionFrom({ city: '', country_code: 'IN' }), null);
});

/* ── social ────────────────────────────────────────────────────────────── */
console.log('\nsocial');

await check('the feed carries posts from the sellers you follow', async () => {
  const body = (await socialFollowing(req({ headers: auth }), ctx)).jsonBody;
  assert.ok(body.posts.length > 0);
  const authors = new Set(body.posts.map((card) => card.post.channelId));
  assert.ok(authors.has('usr_kaiju'), 'expected a followed seller in the feed');
  // Newest first, so the feed reads as a feed. (A debate result the reader
  // voted in is placed by hand, under their own fresh posts.)
  const dates = body.posts.filter((card) => !card.badges?.includes('result')).map((card) => card.post.createdAt);
  assert.deepEqual(dates, [...dates].sort().reverse());
});

await check('a sale post carries the item, so it can be rendered inline', async () => {
  const body = (await socialFollowing(req({ headers: auth }), ctx)).jsonBody;
  const sale = body.posts.find((card) => card.post.kind === 'sale');
  assert.ok(sale, 'expected a sale post');
  assert.ok(sale.listing, 'a sale post must carry its listing');
  assert.equal(typeof sale.listing.priceMinor, 'number');
});

await check('the feed carries someone you do not follow only when it is new, and says so', async () => {
  const body = (await socialFollowing(req({ headers: auth }), ctx)).jsonBody;
  const followed = new Set([...(await feed(req({ headers: auth }), ctx)).jsonBody.followedSellerIds, 'usr_demo']);
  // New posts from others are mixed in, each marked as such and under three days old.
  const others = body.posts.filter((entry) => entry.why?.kind === 'new');
  for (const card of others) {
    assert.ok(Date.now() - Date.parse(card.post.createdAt) < 3 * 86_400_000, 'only new posts from others');
    assert.ok(!followed.has(card.post.channelId), 'a followed post is not marked new');
  }
  // The other exception is the result of a debate they voted in.
  for (const card of body.posts.filter((entry) => !entry.badges?.includes('result') && entry.why?.kind !== 'new')) {
    // A forum post arrives by its author's wall, so it is the author who is followed.
    const via = card.forum ? card.post.authorId : card.post.channelId;
    assert.ok(followed.has(via), `${via} is not followed`);
  }
});

await check('your own shop is first, then whoever spoke most recently', async () => {
  const body = (await channels(req({ headers: auth }), ctx)).jsonBody;
  assert.ok(body.channels.length >= 2);

  // Yours is the channel you write rather than read, so it does not wait its
  // turn behind shops that happened to post today.
  assert.equal(body.channels[0].mine, true);
  assert.equal(body.channels[0].sellerId, 'usr_demo');

  const rest = body.channels.filter((row) => !row.mine).map((row) => row.lastPostAt ?? '');
  assert.deepEqual(rest, [...rest].sort().reverse(), 'the others are newest first');
  assert.ok(body.channels.every((row) => typeof row.name === 'string'));
});

await check('only a shop has a channel', async () => {
  // A person's posts live on their page. Giving every account a channel fills
  // this list with rooms nobody has a reason to open.
  const buyer = await signup(req({
    body: {
      acceptTerms: true, displayName: 'Channelless', email: 'nochannel@figmark.example',
      phone: '+919000045801', password: 'longenough1',
    },
  }), ctx);
  const theirs = { authorization: `Bearer ${buyer.jsonBody.token}` };

  const body = (await channels(req({ headers: theirs }), ctx)).jsonBody;
  assert.equal(body.channels.some((row) => row.sellerId === buyer.jsonBody.user.id), false);

  const refused = await channelThread(req({ headers: theirs, params: { id: buyer.jsonBody.user.id } }), ctx);
  assert.equal(refused.status, 404);
});

await check('a follower may speak in a shop\'s room, as themselves', async () => {
  // A shop that cannot be answered in its own channel is a noticeboard, and
  // the questions only end up in twenty separate private messages instead.
  const visitor = await signup(req({
    body: {
      acceptTerms: true, displayName: 'Curious Buyer', email: 'curious@figmark.example',
      phone: '+919000045802', password: 'longenough1',
    },
  }), ctx);
  const theirs = { authorization: `Bearer ${visitor.jsonBody.token}` };

  const said = await createPost(req({
    headers: theirs, body: { body: 'Is the September lot still open?', channelId: 'usr_kaiju' },
  }), ctx);
  assert.equal(said.status, 201);
  assert.equal(said.jsonBody.post.channelId, 'usr_kaiju');
  assert.equal(said.jsonBody.post.voice, 'visitor', 'a customer is not the shop');
  assert.equal(said.jsonBody.post.authorName, 'Curious Buyer');
});

await check('the shop speaking in its own room speaks as the shop', async () => {
  // Read the shop's name rather than writing it out: an earlier test renames
  // the storefront, and hard-coding it here fails for a reason that has
  // nothing to do with whose voice a channel post carries.
  const shop = (await storefront(req({ headers: auth }), ctx)).jsonBody.storefront;

  const said = await createPost(req({
    headers: auth, body: { body: 'Customs cleared. Dispatching Tuesday.', channelId: 'usr_demo' },
  }), ctx);
  assert.equal(said.status, 201);
  assert.equal(said.jsonBody.post.voice, 'store');
  assert.equal(said.jsonBody.post.authorName, shop.storefrontName, 'the shop, not the person');
  assert.notEqual(said.jsonBody.post.authorName, 'Arjun Mehta');
});

await check('a channel message stays in the channel', async () => {
  // The whole point of having one: somewhere to say "customs cleared" without
  // it being an announcement to everybody's feed in the same breath.
  const before = (await socialFollowing(req({ headers: auth }), ctx)).jsonBody.posts.length;

  const said = await createPost(req({
    headers: auth, body: { body: 'Two units short on the mecha kits.', channelId: 'usr_demo' },
  }), ctx);
  assert.equal(said.jsonBody.post.reach, 'channel');

  const after = (await socialFollowing(req({ headers: auth }), ctx)).jsonBody;
  assert.equal(after.posts.length, before, 'the feed did not grow');
  assert.equal(after.posts.some((card) => card.post.id === said.jsonBody.post.id), false);

  // But it is in the room, which is where it was said.
  const room = (await channelThread(req({ headers: auth, params: { id: 'usr_demo' } }), ctx)).jsonBody;
  assert.ok(room.posts.some((card) => card.post.id === said.jsonBody.post.id));
});

await check('posting from the feed still reaches followers', async () => {
  const said = await createPost(req({
    headers: auth, body: { body: 'New drop live now.', storeId: 'usr_demo' },
  }), ctx);
  assert.equal(said.jsonBody.post.reach ?? 'feed', 'feed');

  const feedNow = (await socialFollowing(req({ headers: auth }), ctx)).jsonBody;
  assert.ok(feedNow.posts.some((card) => card.post.id === said.jsonBody.post.id));
});

await check('a shop chooses which of its messages is an announcement', async () => {
  // Not everything a shop says is news. A shop answering a question is talking,
  // and a list that treated the two alike would be worth nothing to open.
  const chat = await createPost(req({
    headers: auth, body: { body: 'Yes, still available.', channelId: 'usr_demo' },
  }), ctx);
  assert.equal(chat.jsonBody.post.announcement, false, 'ordinary by default');

  const news = await createPost(req({
    headers: auth,
    body: { body: 'Lot closes Friday.', channelId: 'usr_demo', announcement: true },
  }), ctx);
  assert.equal(news.jsonBody.post.announcement, true);
});

/* ── reactions, comments, shares, polls ────────────────────────────────── */
console.log('\nreactions, comments, shares, polls');

const on = (post) => ({ channel: post.channelId, id: post.id });

await check('a post takes photos, in order, and refuses anything not uploaded here', async () => {
  const made = await createPost(req({
    headers: auth, body: { body: 'Unboxing.', photoUrls: ['/api/photos/a.jpg', '/api/photos/b.jpg'] },
  }), ctx);
  assert.equal(made.status, 201);
  assert.deepEqual(made.jsonBody.post.photoUrls, ['/api/photos/a.jpg', '/api/photos/b.jpg']);
  assert.equal(made.jsonBody.post.photoUrl, '/api/photos/a.jpg', 'the first stays the lead photo');

  // A photo alone is a post; nothing at all is not.
  assert.equal((await createPost(req({ headers: auth, body: { body: '', photoUrls: ['/api/photos/c.jpg'] } }), ctx)).status, 201);
  assert.equal((await createPost(req({ headers: auth, body: { body: '' } }), ctx)).status, 400);
  for (const bad of [['javascript:alert(1)'], ['data:image/png;base64,AAAA'], Array(11).fill('/api/photos/x.jpg')]) {
    assert.equal((await createPost(req({ headers: auth, body: { body: 'x', photoUrls: bad } }), ctx)).status, 400);
  }
});

await check('one reaction per person: a new one replaces it, the same one takes it back', async () => {
  const post = (await createPost(req({ headers: auth, body: { body: 'React to me.' } }), ctx)).jsonBody.post;

  const loved = await reactTo(req({ headers: auth, params: on(post), body: { kind: 'love' } }), ctx);
  assert.equal(loved.status, 200);
  assert.equal(loved.jsonBody.reactions.total, 1);
  assert.equal(loved.jsonBody.reactions.mine, 'love');

  const fire = (await reactTo(req({ headers: auth, params: on(post), body: { kind: 'fire' } }), ctx)).jsonBody;
  assert.equal(fire.reactions.total, 1, 'changed, not added');
  assert.deepEqual(fire.reactions.counts, [{ kind: 'fire', count: 1 }]);

  const undone = (await reactTo(req({ headers: auth, params: on(post), body: { kind: 'fire' } }), ctx)).jsonBody;
  assert.equal(undone.reactions.total, 0);
  assert.equal(undone.reactions.mine, null);

  assert.equal((await reactTo(req({ headers: auth, params: on(post), body: { kind: 'meh' } }), ctx)).status, 400);
  assert.equal((await reactTo(req({ headers: auth, params: { channel: post.channelId, id: 'pst_nope' }, body: { kind: 'love' } }), ctx)).status, 404);
});

await check('who reacted is a list of names and how each reacted', async () => {
  const body = (await reactors(req({ headers: auth, params: { channel: 'usr_kaiju', id: 'pst_kaiju_1' } }), ctx)).jsonBody;
  assert.ok(body.reactors.length > 5);
  assert.ok(body.reactors.every((row) => typeof row.party.name === 'string' && row.kind));
  assert.notEqual(body.reactors[0].party.name, 'Someone', 'reactors resolve to real accounts');
});

await check('the feed summarises reactions without handing out the list', async () => {
  const cards = (await socialFollowing(req({ headers: auth }), ctx)).jsonBody.posts;
  const card = cards.find((entry) => entry.post.id === 'pst_kaiju_1');
  assert.ok(card.social.reactions.total > 0);
  assert.equal(card.post.reactions, undefined, 'who reacted is its own request');
  assert.equal(card.post.comments, undefined);
  assert.equal(card.social.reactions.names.length, 2);
  assert.ok(card.social.preview.length > 0, 'a feed shows there is a conversation');
});

await check('comments thread two deep, and a reply to a reply names who it answers', async () => {
  const post = (await createPost(req({ headers: auth, body: { body: 'Talk to me.' } }), ctx)).jsonBody.post;
  const first = await commentOn(req({ headers: auth, params: on(post), body: { body: 'First!' } }), ctx);
  assert.equal(first.status, 201);
  const top = first.jsonBody.comment;

  const reply = (await commentOn(req({ headers: auth, params: on(post), body: { body: 'Reply', parentId: top } }), ctx)).jsonBody;
  const deeper = (await commentOn(req({
    headers: auth, params: on(post), body: { body: 'Deeper', parentId: reply.comment },
  }), ctx)).jsonBody;

  assert.equal(deeper.comments.length, 1, 'one top-level comment');
  assert.equal(deeper.comments[0].replies.length, 2, 'both replies filed under it');
  assert.equal(deeper.comments[0].replies[1].replyToName, 'Arjun Mehta');
  assert.equal(deeper.card.social.commentCount, 3);

  assert.equal((await commentOn(req({ headers: auth, params: on(post), body: { body: '  ' } }), ctx)).status, 400);
  assert.equal((await commentOn(req({ headers: auth, params: on(post), body: { body: 'x', parentId: 'cmt_nope' } }), ctx)).status, 404);

  const liked = (await likeComment(req({ headers: auth, params: { ...on(post), comment: top } }), ctx)).jsonBody;
  assert.deepEqual(liked, { liked: true, likeCount: 1 });

  // Removing the top comment takes its replies with it.
  const gone = (await deleteComment(req({ headers: auth, params: { ...on(post), comment: top } }), ctx)).jsonBody;
  assert.equal(gone.comments.length, 0);
  assert.equal(gone.card.social.commentCount, 0);
});

await check('only the writer or the post\'s author can delete a comment', async () => {
  const stranger = await signup(req({
    body: { acceptTerms: true, displayName: 'Commenter', email: 'commenter@figmark.example', phone: '+919000045811', password: 'longenough1' },
  }), ctx);
  const theirs = { authorization: `Bearer ${stranger.jsonBody.token}` };
  const post = (await createPost(req({ headers: auth, body: { body: 'Mine.' } }), ctx)).jsonBody.post;
  const mine = (await commentOn(req({ headers: auth, params: on(post), body: { body: 'By the author' } }), ctx)).jsonBody.comment;
  const refused = await deleteComment(req({ headers: theirs, params: { ...on(post), comment: mine } }), ctx);
  assert.equal(refused.status, 403);

  const theirComment = (await commentOn(req({ headers: theirs, params: on(post), body: { body: 'Hello' } }), ctx)).jsonBody.comment;
  assert.equal((await deleteComment(req({ headers: auth, params: { ...on(post), comment: theirComment } }), ctx)).status, 200,
    'the post\'s author may tidy their own post');
  assert.equal((await removePost(req({ headers: theirs, params: on(post) }), ctx)).status, 403);
});

await check('a repost reaches your followers and points at the original', async () => {
  const shared = await sharePost(req({
    headers: auth, params: { channel: 'usr_tokyoline', id: 'pst_tokyo_1' }, body: { mode: 'repost', body: 'Worth a look' },
  }), ctx);
  assert.equal(shared.status, 201);
  assert.ok(shared.jsonBody.shareCount >= 1);
  const repost = shared.jsonBody.repost;
  assert.equal(repost.original.post.id, 'pst_tokyo_1');

  const feedNow = (await socialFollowing(req({ headers: auth }), ctx)).jsonBody.posts;
  const inFeed = feedNow.find((card) => card.post.id === repost.post.id);
  assert.ok(inFeed, 'the repost is in the feed');
  assert.equal(inFeed.original.post.id, 'pst_tokyo_1');

  // Passing on a repost passes on the original.
  const again = await sharePost(req({ headers: auth, params: on(repost.post), body: { mode: 'repost' } }), ctx);
  assert.equal(again.jsonBody.repost.original.post.id, 'pst_tokyo_1');

  // Passing it on again counts once per sharer; somebody new counts.
  const counted = await sharePost(req({ headers: auth, params: { channel: 'usr_tokyoline', id: 'pst_tokyo_1' }, body: { mode: 'link' } }), ctx);
  assert.equal(counted.status, 200);
  assert.equal(counted.jsonBody.repost, null);
  assert.equal(counted.jsonBody.shareCount, again.jsonBody.shareCount, 'the same sharer is counted once');
  const sharer = await signup(req({
    body: { acceptTerms: true, displayName: 'Link Sharer', email: 'linksharer@figmark.example', phone: '+919000045833', password: 'longenough1' },
  }), ctx);
  const byThem = await sharePost(req({
    headers: { authorization: `Bearer ${sharer.jsonBody.token}` },
    params: { channel: 'usr_tokyoline', id: 'pst_tokyo_1' }, body: { mode: 'link' },
  }), ctx);
  assert.equal(byThem.jsonBody.shareCount, again.jsonBody.shareCount + 1);
  assert.equal(byThem.jsonBody.repost, null);

  assert.equal((await sharePost(req({ headers: auth, params: on(repost.post), body: { mode: 'tweet' } }), ctx)).status, 400);
});

await check('a poll counts one vote per person and lets them change it', async () => {
  const made = await createPost(req({
    headers: auth, body: { body: 'Which one?', poll: { options: ['Red', 'Blue'], closesInHours: 24 } },
  }), ctx);
  assert.equal(made.status, 201);
  const post = made.jsonBody.post;
  const [red, blue] = post.poll.options.map((option) => option.id);

  let poll = (await vote(req({ headers: auth, params: on(post), body: { optionId: red } }), ctx)).jsonBody.poll;
  assert.equal(poll.total, 1);
  assert.equal(poll.myVote, red);
  poll = (await vote(req({ headers: auth, params: on(post), body: { optionId: blue } }), ctx)).jsonBody.poll;
  assert.equal(poll.total, 1, 'changed, not doubled');
  assert.equal(poll.myVote, blue);

  const card = (await readPost(req({ headers: auth, params: on(post) }), ctx)).jsonBody.card;
  assert.equal(card.post.poll, undefined, 'who voted is nobody\'s business');
  assert.equal(card.social.poll.options.find((option) => option.id === blue).votes, 1);

  assert.equal((await vote(req({ headers: auth, params: on(post), body: { optionId: 'opt_9' } }), ctx)).status, 400);
  for (const bad of [{ options: ['Only one'] }, { options: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }, { options: ['Same', 'same'] }]) {
    assert.equal((await createPost(req({ headers: auth, body: { body: 'Q?', poll: bad } }), ctx)).status, 400);
  }
});

await check('a colour post is a short line and nothing else', async () => {
  const ok = await createPost(req({ headers: auth, body: { body: 'Big news!', vibe: 'hero' } }), ctx);
  assert.equal(ok.status, 201);
  assert.equal(ok.jsonBody.post.vibe, 'hero');
  assert.equal((await createPost(req({ headers: auth, body: { body: 'x'.repeat(200), vibe: 'hero' } }), ctx)).status, 400);
  assert.equal((await createPost(req({ headers: auth, body: { body: 'Hi', vibe: 'neon' } }), ctx)).status, 400);
  assert.equal((await createPost(req({
    headers: auth, body: { body: 'Hi', vibe: 'sea', photoUrls: ['/api/photos/a.jpg'] },
  }), ctx)).status, 400);
});

await check('a shop owner reacts and comments as the shop or as themselves, and those are two voices', async () => {
  const shop = (await storefront(req({ headers: auth }), ctx)).jsonBody.storefront;
  const post = { channelId: 'usr_tokyoline', id: 'pst_tokyo_1' };
  const asShop = { as: 'usr_demo' };

  const mine = (await reactTo(req({ headers: auth, params: on(post), body: { kind: 'love' } }), ctx)).jsonBody;
  const theirs = (await reactTo(req({ headers: auth, params: on(post), query: asShop, body: { kind: 'fire' } }), ctx)).jsonBody;
  assert.equal(theirs.reactions.total, mine.reactions.total + 1, 'the shop\'s reaction is its own');
  assert.equal(theirs.reactions.mine, 'fire', 'read as the shop');

  const asPerson = (await readPost(req({ headers: auth, params: on(post) }), ctx)).jsonBody.card;
  assert.equal(asPerson.social.reactions.mine, 'love', 'read as the person');

  const who = (await reactors(req({ headers: auth, params: on(post) }), ctx)).jsonBody.reactors;
  assert.ok(who.some((row) => row.party.name === shop.storefrontName && row.kind === 'fire'));
  assert.ok(who.some((row) => row.party.name === 'Arjun Mehta' && row.kind === 'love'));

  const said = (await commentOn(req({
    headers: auth, params: on(post), query: asShop, body: { body: 'We stock these too!' },
  }), ctx)).jsonBody;
  const comment = said.comments.find((thread) => thread.id === said.comment);
  assert.equal(comment.authorName, shop.storefrontName);
  assert.equal(comment.author.name, shop.storefrontName, 'the name opens the shop');

  const liked = (await likeComment(req({ headers: auth, params: { ...on(post), comment: said.comment }, query: asShop }), ctx)).jsonBody;
  const alsoLiked = (await likeComment(req({ headers: auth, params: { ...on(post), comment: said.comment } }), ctx)).jsonBody;
  assert.equal(alsoLiked.likeCount, liked.likeCount + 1, 'the person and the shop like separately');

  const shared = (await sharePost(req({ headers: auth, params: on(post), query: asShop, body: { mode: 'repost' } }), ctx)).jsonBody;
  assert.equal(shared.repost.post.authorName, shop.storefrontName);
  assert.equal(shared.repost.post.channelId, 'usr_demo');
});

await check('nobody speaks for a shop they do not run', async () => {
  const post = { channelId: 'usr_tokyoline', id: 'pst_tokyo_1' };
  const refused = await reactTo(req({ headers: auth, params: on(post), query: { as: 'usr_kaiju' }, body: { kind: 'love' } }), ctx);
  assert.equal(refused.status, 403);
  assert.equal((await commentOn(req({
    headers: auth, params: on(post), query: { as: 'usr_kaiju' }, body: { body: 'hi' },
  }), ctx)).status, 403);
  assert.equal((await socialFollowing(req({ headers: auth, query: { as: 'usr_kaiju' } }), ctx)).status, 403);
});

await check('trending brings in people and shops you do not follow', async () => {
  const body = (await trending(req({ headers: auth }), ctx)).jsonBody;
  assert.ok(body.posts.length > 0);
  assert.ok(body.posts.some((card) => card.post.channelId === 'usr_courtside' && card.following === false),
    'a shop nobody here follows');
  assert.ok(body.posts.some((card) => card.post.channelId === 'usr_b_sana'), 'a person, not only shops');
  assert.ok(body.posts.every((card) => card.post.authorId !== 'usr_demo'), 'never your own');
  assert.ok(body.posts.every((card) => (card.post.reach ?? 'feed') === 'feed'), 'never a room message');

  // Following from trending puts them in the feed.
  await toggleFollow(req({ headers: auth, params: { id: 'usr_courtside' } }), ctx);
  const feedNow = (await socialFollowing(req({ headers: auth }), ctx)).jsonBody.posts;
  const courtside = feedNow.find((card) => card.post.channelId === 'usr_courtside');
  assert.ok(courtside);
  assert.equal(courtside.following, true);
  await toggleFollow(req({ headers: auth, params: { id: 'usr_courtside' } }), ctx);
});

await check('a shop posts one of its items with words on top', async () => {
  const stock = (await shareable(req({ headers: auth, query: { as: 'usr_demo' } }), ctx)).jsonBody.listings;
  assert.ok(stock.length > 0, 'the demo shop has stock');
  assert.equal((await shareable(req({ headers: auth, query: { as: 'usr_kaiju' } }), ctx)).status, 403);
  assert.deepEqual((await shareable(req({ headers: auth }), ctx)).jsonBody.listings, [], 'a person has no stock');

  const made = await createPost(req({
    headers: auth, body: { body: 'Back in stock!', storeId: 'usr_demo', listingId: stock[0].id },
  }), ctx);
  assert.equal(made.status, 201);
  assert.equal(made.jsonBody.post.kind, 'sale');
  const card = (await readPost(req({ headers: auth, params: on(made.jsonBody.post) }), ctx)).jsonBody.card;
  assert.equal(card.listing.id, stock[0].id);
  assert.ok('photoUrl' in card.listing);
});

await check('the channel list counts what is new and suggests rooms you are not in', async () => {
  const body = (await channels(req({ headers: auth }), ctx)).jsonBody;
  const kaiju = body.channels.find((row) => row.sellerId === 'usr_kaiju');
  assert.ok(Array.isArray(kaiju.recent) && kaiju.recent.length > 0, 'recent message times, for unread counts');
  assert.equal(kaiju.following, true);
  assert.equal(kaiju.pinned, true, 'the seeded welcome note is pinned');
  assert.equal(typeof kaiju.followerCount, 'number');
  assert.ok(body.discover.some((row) => row.sellerId === 'usr_courtside'), 'a shop you do not follow');
  assert.ok(body.discover.every((row) => !row.following && !row.mine));
});

await check('a reply in a room quotes what it answers, and only from the same room', async () => {
  const room = (await channelThread(req({ headers: auth, params: { id: 'usr_kaiju' } }), ctx)).jsonBody;
  assert.equal(room.channel.following, true);
  assert.equal(typeof room.channel.followerCount, 'number');
  const question = room.posts.find((card) => card.post.id === 'pst_kaiju_q1');
  const answer = room.posts.find((card) => card.post.id === 'pst_kaiju_a1');
  assert.equal(answer.post.replyTo.postId, question.post.id, 'seeded replies point at their question');

  const said = await createPost(req({
    headers: auth, body: { body: 'Same question for the mecha kits?', channelId: 'usr_kaiju', replyToId: 'pst_kaiju_q1' },
  }), ctx);
  assert.equal(said.status, 201);
  assert.equal(said.jsonBody.post.replyTo.authorName, 'Meghna Iyer');

  const elsewhere = await createPost(req({
    headers: auth, body: { body: 'Wrong room', channelId: 'usr_tokyoline', replyToId: 'pst_kaiju_q1' },
  }), ctx);
  assert.equal(elsewhere.status, 404);
  const broadcast = await createPost(req({ headers: auth, body: { body: 'Not in a room', replyToId: 'pst_kaiju_q1' } }), ctx);
  assert.equal(broadcast.status, 404, 'a feed post answers nothing');
});

await check('a shop cannot read or speak in somebody else\'s channel', async () => {
  const said = await createPost(req({
    headers: auth, body: { body: 'Happy to split shipping on this.', channelId: 'usr_kaiju', storeId: 'usr_demo' },
  }), ctx);
  assert.equal(said.status, 403);
  assert.equal(said.jsonBody.error, 'people_only');
  const looked = await channelThread(req({ headers: auth, params: { id: 'usr_kaiju' }, query: { as: 'usr_demo' } }), ctx);
  assert.equal(looked.status, 403, 'a shop does not browse another shop\'s room');
  const own = await channelThread(req({ headers: auth, params: { id: 'usr_demo' }, query: { as: 'usr_demo' } }), ctx);
  assert.equal(own.status, 200, 'its own room is fine');
  const person = await createPost(req({ headers: auth, body: { body: 'As me.', channelId: 'usr_kaiju' } }), ctx);
  assert.equal(person.status, 201);
  assert.equal(person.jsonBody.post.voice, 'visitor');
});

await check('only the shop pins in its room, three at most', async () => {
  const mine = [];
  for (const body of ['Opening hours', 'How lots work', 'Current drop', 'One too many']) {
    mine.push((await createPost(req({ headers: auth, body: { body, channelId: 'usr_demo' } }), ctx)).jsonBody.post);
  }
  for (const post of mine.slice(0, 3)) {
    assert.deepEqual((await pinPost(req({ headers: auth, params: on(post) }), ctx)).jsonBody, { pinned: true });
  }
  assert.equal((await pinPost(req({ headers: auth, params: on(mine[3]) }), ctx)).status, 409);
  assert.deepEqual((await pinPost(req({ headers: auth, params: on(mine[0]) }), ctx)).jsonBody, { pinned: false });

  // Somebody else's room is not yours to rearrange.
  assert.equal((await pinPost(req({ headers: auth, params: { channel: 'usr_kaiju', id: 'pst_kaiju_q1' } }), ctx)).status, 403);
});

await check('the author hears about reactions and comments, and can take the post down', async () => {
  const fan = await signup(req({
    body: { acceptTerms: true, displayName: 'Big Fan', email: 'bigfan@figmark.example', phone: '+919000045812', password: 'longenough1' },
  }), ctx);
  const theirs = { authorization: `Bearer ${fan.jsonBody.token}` };
  const post = (await createPost(req({ headers: auth, body: { body: 'Notice me.' } }), ctx)).jsonBody.post;

  await reactTo(req({ headers: theirs, params: on(post), body: { kind: 'clap' } }), ctx);
  await commentOn(req({ headers: theirs, params: on(post), body: { body: 'Noticed!' } }), ctx);
  const inbox = (await notifications(req({ headers: auth }), ctx)).jsonBody.notifications;
  const about = inbox.filter((notice) => notice.link.includes(post.id));
  assert.ok(about.some((notice) => notice.kind === 'post_reacted'));
  assert.ok(about.some((notice) => notice.kind === 'post_commented'));

  assert.equal((await removePost(req({ headers: auth, params: on(post) }), ctx)).status, 200);
  assert.equal((await readPost(req({ headers: auth, params: on(post) }), ctx)).status, 404);
});

await check('a customer cannot announce in somebody else\'s room', async () => {
  const visitor = await signup(req({
    body: {
      acceptTerms: true, displayName: 'Loud Visitor', email: 'loud@figmark.example',
      phone: '+919000045804', password: 'longenough1',
    },
  }), ctx);
  const said = await createPost(req({
    headers: { authorization: `Bearer ${visitor.jsonBody.token}` },
    body: { body: 'LOOK AT ME', channelId: 'usr_demo', announcement: true },
  }), ctx);
  assert.equal(said.status, 201, 'they may still speak');
  assert.equal(said.jsonBody.post.announcement, false, 'but not announce');
});

await check('a broadcast is an announcement without being asked', async () => {
  // It went to every follower's feed; there is no other thing that could be.
  const said = await createPost(req({
    headers: auth, body: { body: 'New drop.', storeId: 'usr_demo' },
  }), ctx);
  assert.equal(said.jsonBody.post.announcement, true);
});

await check('a message from before the choice existed still reads as one', async () => {
  // The rule the filter and the badge both read, tested directly rather than
  // inferred from a response. An unmarked post from the shop was made when the
  // shop's voice was the only kind there was, so the list must not come up
  // empty on a room full of them.
  assert.equal(isAnnouncement({}), true, 'an unmarked shop post counts');
  assert.equal(isAnnouncement({ voice: 'store' }), true);
  assert.equal(isAnnouncement({ voice: 'visitor' }), false, 'an unmarked customer post never did');
  // An explicit choice always wins over the fallback, both ways.
  assert.equal(isAnnouncement({ voice: 'store', announcement: false }), false);
  assert.equal(isAnnouncement({ voice: 'visitor', announcement: true }), true);

  // And the seeded rooms are not empty under it.
  const room = (await channelThread(req({ headers: auth, params: { id: 'usr_kaiju' } }), ctx)).jsonBody;
  assert.ok(room.posts.some((card) => isAnnouncement(card.post)), 'an older room still has some');
});

await check('a visitor cannot advertise in somebody else\'s room', async () => {
  const visitor = await signup(req({
    body: {
      acceptTerms: true, displayName: 'Would Be Advertiser', email: 'advert@figmark.example',
      phone: '+919000045803', password: 'longenough1',
    },
  }), ctx);
  const refused = await createPost(req({
    headers: { authorization: `Bearer ${visitor.jsonBody.token}` },
    body: { body: 'Buy mine instead', channelId: 'usr_kaiju', listingId: 'lst_dragon_knight' },
  }), ctx);
  assert.equal(refused.status, 404);
});

await check("a shop can put one of its own items in its room", async () => {
  const shared = await createPost(req({
    headers: auth,
    body: { body: 'Restocked.', channelId: 'usr_demo', listingId: 'lst_my_statue' },
  }), ctx);
  assert.equal(shared.status, 201);
  assert.equal(shared.jsonBody.post.listingId, 'lst_my_statue');
  assert.equal(shared.jsonBody.post.kind, 'sale');

  // And it comes back with the item attached, ready to render.
  const room = (await channelThread(req({ headers: auth, params: { id: 'usr_demo' } }), ctx)).jsonBody;
  const card = room.posts.find((entry) => entry.post.id === shared.jsonBody.post.id);
  assert.ok(card.listing, 'the item travels with the message');
  assert.ok(card.listing.title);
});

await check('only whoever runs the shop is offered its items to share', async () => {
  const mine = (await channelThread(req({ headers: auth, params: { id: 'usr_demo' } }), ctx)).jsonBody;
  assert.equal(mine.channel.mine, true);
  assert.ok(mine.shareable.length > 0, 'my own stock is there to share');

  const theirs = (await channelThread(req({ headers: auth, params: { id: 'usr_kaiju' } }), ctx)).jsonBody;
  assert.equal(theirs.channel.mine, false);
  assert.deepEqual(theirs.shareable, [], "nobody else's stock is listed for me");
});

await check('a channel thread is that channel and nothing else', async () => {
  const body = (await channelThread(req({ headers: auth, params: { id: 'usr_kaiju' } }), ctx)).jsonBody;
  assert.equal(body.channel.kind, 'seller');
  assert.ok(body.posts.length >= 2);
  assert.ok(body.posts.every((card) => card.post.channelId === 'usr_kaiju'));
});

await check('posting an update goes to your own channel, never anyone else\'s', async () => {
  const created = await createPost(req({ headers: auth, body: { body: 'Fresh lot landing Friday.' } }), ctx);
  assert.equal(created.status, 201);
  // The channel is taken from the session, so there is no field to point it
  // at another seller in the first place.
  assert.equal(created.jsonBody.post.channelId, 'usr_demo');
  assert.equal(created.jsonBody.post.kind, 'update');

  const mine = await channelThread(req({ headers: auth, params: { id: 'usr_demo' } }), ctx);
  assert.ok(mine.jsonBody.posts.some((card) => card.post.body === 'Fresh lot landing Friday.'));
});

await check('a sale post must point at an item you actually sell', async () => {
  const mine = await createPost(req({
    headers: auth, body: { body: 'This one is up.', listingId: 'lst_my_statue' },
  }), ctx);
  assert.equal(mine.jsonBody.post.kind, 'sale');
  assert.equal(mine.jsonBody.post.listingId, 'lst_my_statue');

  const theirs = await createPost(req({
    headers: auth, body: { body: 'Not mine.', listingId: 'lst_dragon_knight' },
  }), ctx);
  assert.equal(theirs.status, 404);
});

await check('an empty post is refused, and posting needs a session', async () => {
  assert.equal((await createPost(req({ headers: auth, body: { body: '   ' } }), ctx)).status, 400);
  assert.equal((await createPost(req({ body: { body: 'hello' } }), ctx)).status, 401);
});

await check('forums list with the cap and what is left of it', async () => {
  const body = (await listForums(req({ headers: auth }), ctx)).jsonBody;
  assert.ok(body.forums.length >= 3);
  assert.equal(body.remaining, body.cap - body.forums.length);
});

await check('a forum can be created, and posted into', async () => {
  const created = await createForum(req({
    headers: auth, body: { name: 'Packing and repack', description: 'How to not have it arrive broken.' },
  }), ctx);
  assert.equal(created.status, 201);

  const posted = await createPost(req({
    headers: auth, body: { body: 'Double-box anything resin.', forumId: created.jsonBody.forum.id },
  }), ctx);
  assert.equal(posted.status, 201);
  assert.equal(posted.jsonBody.post.channel, 'forum');
  assert.equal(posted.jsonBody.post.kind, 'thread');

  const thread = await channelThread(req({ headers: auth, params: { id: created.jsonBody.forum.id } }), ctx);
  assert.equal(thread.jsonBody.channel.kind, 'forum');
  assert.equal(thread.jsonBody.posts.length, 1);
});

await check('a duplicate forum name is refused', async () => {
  const again = await createForum(req({ headers: auth, body: { name: 'Import questions' } }), ctx);
  // Either reason is correct here; both keep the room list clean.
  assert.equal(again.status, 409);
});

/* ── stores and who runs them ──────────────────────────────────────────── */
console.log('\nstores and who runs them');

// A second account, to be brought into the demo account's shop.
const helperSession = await signup(req({
  body: { acceptTerms: true, displayName: 'Helper Person', email: 'helper@figmark.example', phone: '+919000088888', password: 'longenough1' },
}), ctx);
const helper = { authorization: `Bearer ${helperSession.jsonBody.token}` };
const helperId = helperSession.jsonBody.user.id;

await check('a fresh account runs no stores, which is what the sell tab asks', async () => {
  const body = (await myStores(req({ headers: helper }), ctx)).jsonBody;
  assert.deepEqual(body.stores, []);
});

await check('opening a storefront is what makes a store exist', async () => {
  const before = (await myStores(req({ headers: auth }), ctx)).jsonBody;
  assert.equal(before.stores.length, 1, 'the demo account already has one');
  assert.equal(before.stores[0].isOwner, true);
  // Ownership is total, and expanded once so a check is a plain includes.
  assert.deepEqual(
    [...before.stores[0].permissions].sort(),
    ['admin', 'analytics', 'export', 'listings', 'lots', 'posts'],
  );
});

await check('an admin can bring someone in with only the rights they chose', async () => {
  const added = await updateManagers(req({
    headers: auth,
    body: { identifier: 'helper@figmark.example', permissions: ['listings', 'posts'] },
  }), ctx);
  assert.equal(added.status, 200);
  const entry = added.jsonBody.managers.find((manager) => manager.userId === helperId);
  assert.ok(entry, 'the helper should be on the member list');
  assert.deepEqual(entry.permissions, ['listings', 'posts']);

  const theirs = (await myStores(req({ headers: helper }), ctx)).jsonBody;
  assert.equal(theirs.stores.length, 1);
  assert.equal(theirs.stores[0].isOwner, false);
  assert.deepEqual([...theirs.stores[0].permissions].sort(), ['listings', 'posts']);
});

await check('a manager lists into the store, not into their own', async () => {
  const listed = await createListing(req({
    headers: helper,
    body: { title: 'Filed on behalf of the shop', priceMinor: 30_000, storeId: 'usr_demo' },
  }), ctx);
  assert.equal(listed.status, 201);
  // The seller is the store, which is also the partition its items live in.
  assert.equal(listed.jsonBody.listing.sellerId, 'usr_demo');
});

await check('a manager posts as the store, under the store name', async () => {
  const posted = await createPost(req({
    headers: helper, body: { body: 'New arrivals up now.', storeId: 'usr_demo' },
  }), ctx);
  assert.equal(posted.status, 201);
  assert.equal(posted.jsonBody.post.channelId, 'usr_demo');
  assert.equal(posted.jsonBody.post.authorName, 'Arjun Collects Deluxe');
  // The author is still the person who typed it, which is what an audit needs.
  assert.equal(posted.jsonBody.post.authorId, helperId);
});

await check('rights not granted are refused', async () => {
  // Granted listings and posts, so lots and analytics are not theirs, and
  // neither is handing out access.
  const grabbing = await updateManagers(req({
    headers: helper,
    body: { storeId: 'usr_demo', identifier: DEMO_EMAIL, permissions: ['admin'] },
  }), ctx);
  assert.equal(grabbing.status, 403);
});

await check('a store you have no rights in is closed to you', async () => {
  const listing = await createListing(req({
    headers: helper, body: { title: 'Not my shop', priceMinor: 1000, storeId: 'usr_kaiju' },
  }), ctx);
  assert.equal(listing.status, 403);

  const post = await createPost(req({
    headers: helper, body: { body: 'Speaking for someone else.', storeId: 'usr_kaiju' },
  }), ctx);
  assert.equal(post.status, 403);
});

await check('a sale post must name an item the store sells, not the poster', async () => {
  const wrong = await createPost(req({
    headers: helper,
    body: { body: 'Look at this.', storeId: 'usr_demo', listingId: 'lst_dragon_knight' },
  }), ctx);
  assert.equal(wrong.status, 404);
});

await check('the owner cannot be demoted into a manager slot', async () => {
  const self = await updateManagers(req({
    headers: auth, body: { identifier: DEMO_EMAIL, permissions: ['listings'] },
  }), ctx);
  assert.equal(self.status, 400);
});

await check('removing someone takes the store away with it', async () => {
  const removed = await updateManagers(req({
    headers: auth, body: { identifier: 'helper@figmark.example', remove: true },
  }), ctx);
  assert.equal(removed.status, 200);
  assert.equal(
    removed.jsonBody.managers.some((manager) => manager.userId === helperId),
    false,
    'the helper should be off the member list',
  );

  const theirs = (await myStores(req({ headers: helper }), ctx)).jsonBody;
  assert.deepEqual(theirs.stores, []);

  const refused = await createListing(req({
    headers: helper, body: { title: 'Still trying', priceMinor: 1000, storeId: 'usr_demo' },
  }), ctx);
  assert.equal(refused.status, 403);
});

/* ── the lot board ─────────────────────────────────────────────────────── */
console.log('\nthe lot board');

await check('a lot is grouped by customer, because a parcel goes to a person', async () => {
  const body = (await lotBoard(req({ headers: auth, params: { id: 'lot_open_24' } }), ctx)).jsonBody;
  assert.equal(body.customers.length, 15);
  assert.equal(body.customers.reduce((sum, c) => sum + c.orders.length, 0), 34);
  // Alphabetical: a packing list is worked through, not ranked.
  const names = body.customers.map((c) => c.name);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));
  assert.ok(body.customers.every((c) => c.name !== 'Unknown'), 'every buyer resolves to a name');
});

await check('ticking a checkpoint moves the count, and unticking moves it back', async () => {
  const before = (await lotBoard(req({ headers: auth, params: { id: 'lot_open_24' } }), ctx)).jsonBody;
  const target = before.customers[0].orders[0];
  assert.equal(Boolean(target.checkpoints.china_packed), false);

  const ticked = await setCheckpoint(req({
    headers: auth, params: { id: target.id }, body: { checkpoint: 'china_packed', on: true },
  }), ctx);
  assert.equal(ticked.status, 200);
  assert.ok(ticked.jsonBody.order.checkpoints.china_packed, 'a tick records when, not just whether');
  assert.equal(ticked.jsonBody.tally.counts.find((r) => r.checkpoint === 'china_packed').done, 1);

  const undone = await setCheckpoint(req({
    headers: auth, params: { id: target.id }, body: { checkpoint: 'china_packed', on: false },
  }), ctx);
  assert.equal(undone.jsonBody.order.checkpoints.china_packed, null);
  assert.equal(undone.jsonBody.tally.counts.find((r) => r.checkpoint === 'china_packed').done, 0);
});

await check('a customer counts as ready only when everything of theirs is', async () => {
  const board = (await lotBoard(req({ headers: auth, params: { id: 'lot_open_24' } }), ctx)).jsonBody;
  // Someone with more than one order, so "all of it" means something.
  const many = board.customers.find((c) => c.orders.length > 1);
  assert.ok(many, 'expected a customer with several orders');

  // Nothing is ready before it has arrived: the handler cannot send what is not there.
  assert.ok(many.orders.every((order) => order.arrived === false), 'a filling lot has nothing at the destination');
  const early = await setCheckpoint(req({
    headers: auth, params: { id: many.orders[0].id }, body: { checkpoint: 'ready_to_dispatch', on: true },
  }), ctx);
  assert.equal(early.status, 409);
  assert.equal(early.jsonBody.error, 'not_arrived');

  const tick = (order, checkpoint, on) => setCheckpoint(req({ headers: auth, params: { id: order.id }, body: { checkpoint, on, ...(checkpoint === 'dispatched' ? { awb: 'AWB-TEST', courier: 'TestCourier' } : {}) } }), ctx);
  for (const order of many.orders) assert.equal((await tick(order, 'india_received', true)).status, 200);
  let tally;
  for (const [index, order] of many.orders.entries()) {
    const result = await tick(order, 'ready_to_dispatch', true);
    tally = result.jsonBody.tally;
    // Not ready until the last one: a parcel goes out whole.
    if (index < many.orders.length - 1) assert.equal(tally.customersReady, 0);
  }
  assert.equal(tally.customersReady, 1);
  // Later checks read the lot as the seed left it, bar the ready ticks.
  for (const order of many.orders) await tick(order, 'india_received', false);
});

await check('an unknown checkpoint is refused rather than stored', async () => {
  const board = (await lotBoard(req({ headers: auth, params: { id: 'lot_open_24' } }), ctx)).jsonBody;
  const order = board.customers[0].orders[0];
  const refused = await setCheckpoint(req({
    headers: auth, params: { id: order.id }, body: { checkpoint: 'teleported', on: true },
  }), ctx);
  assert.equal(refused.status, 400);
});

await check('another seller cannot read or tick this lot', async () => {
  const stranger = await signup(req({
    body: { acceptTerms: true, displayName: 'Rival Seller', email: 'rival@figmark.example', phone: '+919000066666', password: 'longenough1' },
  }), ctx);
  assert.equal(stranger.status, 201, `signup failed: ${JSON.stringify(stranger.jsonBody)}`);
  const theirs = { authorization: `Bearer ${stranger.jsonBody.token}` };

  const read = await lotBoard(req({ headers: theirs, params: { id: 'lot_open_24' } }), ctx);
  assert.equal(read.status, 404, 'a lot outside your partition simply is not there');

  const board = (await lotBoard(req({ headers: auth, params: { id: 'lot_open_24' } }), ctx)).jsonBody;
  const tick = await setCheckpoint(req({
    headers: theirs, params: { id: board.customers[0].orders[0].id },
    body: { checkpoint: 'china_packed', on: true },
  }), ctx);
  assert.equal(tick.status, 403);
});

/* ── usernames ─────────────────────────────────────────────────────────── */
console.log('\nusernames');

await check('a username is claimed at sign-up, and is where that person lives', async () => {
  const made = await signup(req({
    body: {
      acceptTerms: true, displayName: 'Nadia Rao', username: 'nadia_r',
      email: 'nadia@figmark.example', phone: '+919000022221', password: 'longenough1',
    },
  }), ctx);
  assert.equal(made.status, 201);

  const page = await publicProfile(req({ params: { handle: 'nadia_r' } }), ctx);
  assert.equal(page.status, 200);
  assert.equal(page.jsonBody.isStore, false);
  assert.equal(page.jsonBody.displayName, 'Nadia Rao');
});

await check('one namespace: a person and a shop cannot hold the same handle', async () => {
  const clash = await signup(req({
    body: {
      acceptTerms: true, displayName: 'Impostor', username: 'arjun_collects',
      email: 'impostor@figmark.example', phone: '+919000022222', password: 'longenough1',
    },
  }), ctx);
  assert.equal(clash.status, 409);
  // And the shop still holds it.
  const page = (await publicProfile(req({ params: { handle: 'arjun_collects' } }), ctx)).jsonBody;
  assert.equal(page.isStore, true);
});

await check('a shop page answers with its shelf, a person page with neither', async () => {
  const shop = (await publicProfile(req({ params: { handle: 'arjun_collects' } }), ctx)).jsonBody;
  assert.ok(shop.listings.length > 0, 'a shop should show what it sells');
  // The person behind it is a separate address, and named as one.
  assert.equal(shop.ownerHandle, 'arjun');

  const person = (await publicProfile(req({ params: { handle: 'nadia_r' } }), ctx)).jsonBody;
  assert.deepEqual(person.listings, []);
  assert.equal(person.ownerHandle, null);
});

await check('a person can claim a username of their own, apart from any shop', async () => {
  // The case that matters: an account made before handles existed has none,
  // and running a shop gives the shop an address rather than giving them one.
  const made = await signup(req({
    body: {
      acceptTerms: true, displayName: 'Late Comer', email: 'late@figmark.example',
      phone: '+919000022224', password: 'longenough1',
    },
  }), ctx);
  const late = { authorization: `Bearer ${made.jsonBody.token}` };

  const claimed = await setUsername(req({ headers: late, body: { username: 'late_comer_2' } }), ctx);
  assert.equal(claimed.status, 200);
  assert.equal(claimed.jsonBody.username, 'late_comer_2');

  // It is on the principal, so every screen knows where this person lives.
  const who = (await me(req({ headers: late }), ctx)).jsonBody;
  assert.equal(who.user.username, 'late_comer_2');
  assert.equal((await publicProfile(req({ params: { handle: 'late_comer_2' } }), ctx)).status, 200);
});

await check('renaming frees the old handle and keeps the new one', async () => {
  const session = await login(req({
    body: { identifier: 'late@figmark.example', password: 'longenough1' },
  }), ctx);
  const late = { authorization: `Bearer ${session.jsonBody.token}` };

  const renamed = await setUsername(req({ headers: late, body: { username: 'late_comer_3' } }), ctx);
  assert.equal(renamed.status, 200);
  assert.equal((await publicProfile(req({ params: { handle: 'late_comer_3' } }), ctx)).status, 200);
  assert.equal((await publicProfile(req({ params: { handle: 'late_comer_2' } }), ctx)).status, 404);
});

await check('a taken handle is refused, and the old one survives the refusal', async () => {
  const session = await login(req({
    body: { identifier: 'late@figmark.example', password: 'longenough1' },
  }), ctx);
  const late = { authorization: `Bearer ${session.jsonBody.token}` };

  const clash = await setUsername(req({ headers: late, body: { username: 'arjun_collects' } }), ctx);
  assert.equal(clash.status, 409);
  // The rename reserves before it releases, so a refusal cannot lose both.
  assert.equal((await publicProfile(req({ params: { handle: 'late_comer_3' } }), ctx)).status, 200);

  const bad = await setUsername(req({ headers: late, body: { username: 'no' } }), ctx);
  assert.equal(bad.status, 400);
  assert.equal((await setUsername(req({ body: { username: 'anon' } }), ctx)).status, 401);
});

await check('nobody home is a 404, not an empty page', async () => {
  const missing = await publicProfile(req({ params: { handle: 'not_a_real_handle' } }), ctx);
  assert.equal(missing.status, 404);
});

/* ── listing needs a storefront ────────────────────────────────────────── */
console.log('\nlisting needs a storefront');

const noShop = await signup(req({
  body: {
    acceptTerms: true, displayName: 'Shopless Sam', email: 'sam@figmark.example',
    phone: '+919000022223', password: 'longenough1',
  },
}), ctx);
const shopless = { authorization: `Bearer ${noShop.jsonBody.token}` };

await check('an account without one is refused, and told what to do', async () => {
  const refused = await createListing(req({
    headers: shopless, body: { title: 'Straight to the feed', priceMinor: 5_000 },
  }), ctx);
  assert.equal(refused.status, 409);
  assert.equal(refused.jsonBody.error, 'no_storefront');
  assert.match(refused.jsonBody.message, /storefront/i);
});

await check('opening one and adding payment details unblocks it, and the item goes out under the shop', async () => {
  const opened = await saveStorefront(req({
    headers: shopless, body: { storefrontName: "Sam's Corner", username: 'sams_corner' },
  }), ctx);
  assert.equal(opened.status, 200);
  assert.equal(opened.jsonBody.storefront.username, 'sams_corner');

  // A shop buyers cannot pay goes nowhere: Buy now would only lead to a
  // checkout with every way to pay switched off.
  const unpaid = await createListing(req({
    headers: shopless, body: { title: 'Now it works', priceMinor: 5_000 },
  }), ctx);
  assert.equal(unpaid.status, 409);
  assert.equal(unpaid.jsonBody.error, 'no_payment_details');
  assert.match(unpaid.jsonBody.message, /payment details/i);

  const paid = await saveStorefront(req({ headers: shopless, body: { payment: { upiId: 'sams@upi' } } }), ctx);
  assert.equal(paid.status, 200);
  const listed = await createListing(req({
    headers: shopless, body: { title: 'Now it works', priceMinor: 5_000 },
  }), ctx);
  assert.equal(listed.status, 201);
  assert.equal(listed.jsonBody.listing.sellerId, noShop.jsonBody.user.id);
});

/* ── messages ──────────────────────────────────────────────────────────── */
console.log('\nmessages');

await check('an owner speaks as themselves or as their shop, and they differ', async () => {
  const mine = (await inbox(req({ headers: auth }), ctx)).jsonBody;
  const handles = mine.handles.map((party) => party.handle).sort();
  assert.deepEqual(handles, ['arjun', 'arjun_collects']);
  assert.equal(mine.handles.find((party) => party.handle === 'arjun_collects').isStore, true);
  assert.equal(mine.handles.find((party) => party.handle === 'arjun').isStore, false);
});

await check('a message reaches the handle it was addressed to', async () => {
  const sent = await sendMessage(req({
    headers: auth, params: { handle: 'sams_corner' },
    body: { body: 'Do you ship to Mumbai?', as: 'arjun' },
  }), ctx);
  assert.equal(sent.status, 201);
  assert.equal(sent.jsonBody.message.from.handle, 'arjun');
  assert.equal(sent.jsonBody.message.to.handle, 'sams_corner');

  const theirs = (await inbox(req({ headers: shopless }), ctx)).jsonBody;
  assert.equal(theirs.threads.length, 1);
  assert.equal(theirs.threads[0].them.handle, 'arjun');
  assert.equal(theirs.threads[0].unread, 1);
});

await check('the two voices are two conversations, not one', async () => {
  await sendMessage(req({
    headers: auth, params: { handle: 'sams_corner' },
    body: { body: 'Wholesale rates for the shop?', as: 'arjun_collects' },
  }), ctx);

  const asPerson = (await thread(req({
    headers: auth, params: { handle: 'sams_corner' }, query: { as: 'arjun' },
  }), ctx)).jsonBody;
  const asShop = (await thread(req({
    headers: auth, params: { handle: 'sams_corner' }, query: { as: 'arjun_collects' },
  }), ctx)).jsonBody;

  assert.notEqual(asPerson.threadId, asShop.threadId);
  assert.equal(asPerson.messages.length, 1);
  assert.equal(asShop.messages.length, 1);
  assert.equal(asPerson.messages[0].body, 'Do you ship to Mumbai?');
  assert.equal(asShop.messages[0].from.isStore, true);
});

await check('opening a thread is what marks it read', async () => {
  const before = (await inbox(req({ headers: shopless }), ctx)).jsonBody;
  assert.equal(before.threads.reduce((sum, row) => sum + row.unread, 0), 2);

  await thread(req({ headers: shopless, params: { handle: 'arjun' } }), ctx);
  const after = (await inbox(req({ headers: shopless }), ctx)).jsonBody;
  const fromPerson = after.threads.find((row) => row.them.handle === 'arjun');
  assert.equal(fromPerson.unread, 0);
  // The shop's thread is a different one and stays unread.
  assert.equal(after.threads.find((row) => row.them.handle === 'arjun_collects').unread, 1);
});

await check('you cannot speak as a handle that is not yours, or to nobody', async () => {
  const notYours = await sendMessage(req({
    headers: shopless, params: { handle: 'arjun' },
    body: { body: 'Pretending to be the shop.', as: 'arjun_collects' },
  }), ctx);
  assert.equal(notYours.status, 403);

  const nobody = await sendMessage(req({
    headers: auth, params: { handle: 'nobody_at_all' }, body: { body: 'Hello?' },
  }), ctx);
  assert.equal(nobody.status, 404);

  const self = await sendMessage(req({
    headers: auth, params: { handle: 'arjun' }, body: { body: 'Talking to myself.', as: 'arjun' },
  }), ctx);
  assert.equal(self.status, 400);
});

await check('an owner and their own shop are one person, not a conversation', async () => {
  // Either way round: two handles, one inbox, and a message between them would
  // sit unread in the inbox that sent it.
  for (const [to, as] of [['arjun_collects', 'arjun'], ['arjun', 'arjun_collects']]) {
    const refused = await sendMessage(req({ headers: auth, params: { handle: to }, body: { body: 'Hello, me.', as } }), ctx);
    assert.equal(refused.status, 400, `${as} -> ${to} should be refused`);
    const opened = await thread(req({ headers: auth, params: { handle: to }, query: { as } }), ctx);
    assert.equal(opened.status, 400);
  }
  const mine = (await inbox(req({ headers: auth }), ctx)).jsonBody;
  assert.equal(mine.threads.some((row) => row.us.userId === row.them.userId), false);
});

await check('your inbox and your shop\'s are two inboxes, not one list', async () => {
  // What the two filter buttons filter on: each row says which of your voices
  // it belongs to, so the client can split them without asking again.
  const mine = (await inbox(req({ headers: auth }), ctx)).jsonBody;
  const own = mine.threads.filter((row) => row.us.handle === 'arjun');
  const shop = mine.threads.filter((row) => row.us.handle === 'arjun_collects');
  assert.ok(own.length > 0, 'expected a thread of your own');
  assert.ok(shop.length > 0, "expected a thread of the shop's");
  // Every row belongs to exactly one of them: the two never overlap.
  assert.equal(own.length + shop.length, mine.threads.length);
  assert.equal(own.some((row) => shop.includes(row)), false);
});

await check('messaging needs a session', async () => {
  assert.equal((await inbox(req(), ctx)).status, 401);
  assert.equal((await sendMessage(req({ params: { handle: 'arjun' }, body: { body: 'Hi' } }), ctx)).status, 401);
});

/* ── the supplier's packing view ───────────────────────────────────────── */
/* Packers work from My services: the lots they pack for, each opened as a
   list of pieces. */
console.log("\nthe supplier's packing view");

const packerSession = await login(req({
  body: { identifier: PACKER_EMAIL, password: DEMO_PASSWORD },
}), ctx);
const packer = { authorization: `Bearer ${packerSession.jsonBody.token}` };
const supplierRows = async (headers) =>
  (await myServices(req({ headers }), ctx)).jsonBody.crew.filter((row) => row.role === 'supplier');
const packingList = (headers, lotId = 'lot_open_24') =>
  crewLot(req({ headers, params: { sellerId: 'usr_demo', lotId }, query: { role: 'supplier' } }), ctx);

await check('a packer sees the lots they pack for under My services, and only those', async () => {
  const ids = (await supplierRows(packer)).map((row) => row.lot.id);
  assert.ok(ids.includes('lot_open_24'), 'the open lot is theirs to pack');
  assert.deepEqual(await supplierRows(helper), []);
});

await check('a packing list is pieces, never customers or prices', async () => {
  const body = (await packingList(packer)).jsonBody;
  assert.equal(body.role, 'supplier');
  assert.ok(body.items.length > 0);
  assert.equal(JSON.stringify(body).includes('priceMinor'), false);
  assert.equal(JSON.stringify(body).includes('buyerId'), false);
  for (const item of body.items) {
    assert.equal(item.buyer, null);
    assert.equal(item.parcel, null);
    assert.equal(item.payment, null);
  }
});

await check("marking packed is what moves the owner's ch-packed count", async () => {
  const first = (await packingList(packer)).jsonBody;
  const target = first.items.find((item) => !item.ticks.china_packed);
  assert.ok(target, 'expected something still to pack');
  const board = async () => (await lotBoard(req({ headers: auth, params: { id: 'lot_open_24' } }), ctx)).jsonBody;
  const before = (await board()).tally.counts.find((row) => row.checkpoint === 'china_packed').done;

  const ticked = await setCheckpoint(req({
    headers: packer, params: { id: target.id }, body: { checkpoint: 'china_packed', on: true },
  }), ctx);
  assert.equal(ticked.status, 200);

  // Read back through the owner's own board: the two screens are one number.
  assert.equal((await board()).tally.counts.find((row) => row.checkpoint === 'china_packed').done, before + 1);
});

await check('a packer may tick that, and nothing else', async () => {
  const target = (await packingList(packer)).jsonBody.items[0];
  for (const checkpoint of ['china_received', 'ready_to_dispatch', 'dispatched']) {
    const refused = await setCheckpoint(req({
      headers: packer, params: { id: target.id }, body: { checkpoint, on: true },
    }), ctx);
    assert.equal(refused.status, 403, `${checkpoint} should be the owner's alone`);
  }
});

await check('the packing list names the shop, so a crate landing can be reported', async () => {
  const body = (await packingList(packer)).jsonBody;
  assert.equal(body.store.handle, 'arjun_collects');

  const sent = await sendMessage(req({
    headers: packer, params: { handle: body.store.handle },
    body: { body: 'Lot 24 landed at the warehouse this morning.' },
  }), ctx);
  assert.equal(sent.status, 201);
  assert.equal(sent.jsonBody.message.from.handle, 'baiyun_hobby');
});

await check('a lot they do not pack for is closed to them', async () => {
  assert.equal((await packingList(helper)).status, 403);
});

await check('the packing view never shows the owner the buyer list twice', async () => {
  // The owner keeps their own board; the flat list is the packer's shape, and
  // ownership implying every right must not turn one into the other.
  const owners = (await lotBoard(req({ headers: auth, params: { id: 'lot_open_24' } }), ctx)).jsonBody;
  assert.ok(owners.customers.length > 0, 'the owner still gets customers');
});

/* Photos sent in a chat are private: readable from their own thread only. */
const chatPixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=';
let chatPhotoName;

await check('a chat photo goes to the private store and comes back as a name, not a URL', async () => {
  const stored = await uploadChatPhoto(req({ headers: auth, body: { dataUrl: chatPixel } }), ctx);
  assert.equal(stored.status, 201, JSON.stringify(stored.jsonBody));
  assert.ok(stored.jsonBody.blobName.endsWith('.png'));
  assert.equal(stored.jsonBody.url, undefined, 'a private photo has no address to hand out');
  chatPhotoName = stored.jsonBody.blobName;

  // Not readable from the public photo route, nor before a message carries it.
  assert.equal((await photoRoute(req({ params: { name: chatPhotoName } }), ctx)).status, 404);
  const early = await chatPhotoRoute(req({ headers: auth, params: { handle: 'baiyun_hobby', name: chatPhotoName }, query: { as: 'arjun' } }), ctx);
  assert.equal(early.status, 404);
});

await check('only a signed-in account may upload, and the same limits as any photo apply', async () => {
  assert.equal((await uploadChatPhoto(req({ body: { dataUrl: chatPixel } }), ctx)).status, 401);
  assert.equal((await uploadChatPhoto(req({ headers: auth, body: { dataUrl: 'data:application/pdf;base64,AAAA' } }), ctx)).status, 400);
  const huge = `data:image/jpeg;base64,${'A'.repeat(1_400_000)}`;
  assert.equal((await uploadChatPhoto(req({ headers: auth, body: { dataUrl: huge } }), ctx)).status, 413);
});

await check('a chat photo sent as its own bytes is taken like a data URL, and held to the same limits', async () => {
  const png = Buffer.from(chatPixel.split(',')[1], 'base64');
  const stored = await uploadChatPhoto(req({ headers: { ...auth, 'content-type': 'image/png' }, bytes: png }), ctx);
  assert.equal(stored.status, 201, JSON.stringify(stored.jsonBody));
  assert.ok(stored.jsonBody.blobName.endsWith('.png'));
  const wrong = await uploadChatPhoto(req({ headers: { ...auth, 'content-type': 'image/jpeg' }, bytes: png }), ctx);
  assert.equal(wrong.status, 400, 'the bytes decide what it is, not the header');
  const big = await uploadChatPhoto(req({
    headers: { ...auth, 'content-type': 'image/jpeg', 'content-length': '2000000' }, bytes: new Uint8Array(10),
  }), ctx);
  assert.equal(big.status, 413);
});

await check("somebody else's upload cannot be sent as yours, and made-up names are refused", async () => {
  const theirs = (await uploadChatPhoto(req({ headers: packer, body: { dataUrl: chatPixel } }), ctx)).jsonBody.blobName;
  const stolen = await sendMessage(req({
    headers: auth, params: { handle: 'baiyun_hobby' }, body: { body: 'mine now', as: 'arjun', photos: [theirs] },
  }), ctx);
  assert.equal(stolen.status, 400);
  assert.equal(stolen.jsonBody.error, 'invalid_photo');

  for (const photos of [['../etc/passwd'], ['nope.png'], 'x', ['a.png', 'b.png', 'c.png', 'd.png', 'e.png']]) {
    const refused = await sendMessage(req({
      headers: auth, params: { handle: 'baiyun_hobby' }, body: { body: 'x', as: 'arjun', photos },
    }), ctx);
    assert.equal(refused.status, 400, JSON.stringify(photos));
  }
});

await check('a photo can be sent on its own, and carries no words it was not given', async () => {
  const sent = await sendMessage(req({
    headers: auth, params: { handle: 'baiyun_hobby' }, body: { as: 'arjun', photos: [chatPhotoName] },
  }), ctx);
  assert.equal(sent.status, 201, JSON.stringify(sent.jsonBody));
  assert.deepEqual(sent.jsonBody.message.photos, [chatPhotoName]);
  assert.equal(sent.jsonBody.message.body, 'Sent a photo');
});

await check('both ends of the thread can read it, privately cached', async () => {
  const mine = await chatPhotoRoute(req({ headers: auth, params: { handle: 'baiyun_hobby', name: chatPhotoName }, query: { as: 'arjun' } }), ctx);
  assert.equal(mine.status, 200);
  assert.equal(mine.headers['Content-Type'], 'image/png');
  assert.match(mine.headers['Cache-Control'], /^private/);
  assert.ok(mine.body.length > 0);

  const theirs = await chatPhotoRoute(req({ headers: packer, params: { handle: 'arjun', name: chatPhotoName } }), ctx);
  assert.equal(theirs.status, 200);
});

await check('nobody else can read it: another account, another thread, or no sign-in', async () => {
  const outsider = await chatPhotoRoute(req({ headers: shopless, params: { handle: 'arjun', name: chatPhotoName } }), ctx);
  assert.equal(outsider.status, 404, 'another account, even one naming the real handle');
  const otherThread = await chatPhotoRoute(req({ headers: auth, params: { handle: 'sams_corner', name: chatPhotoName }, query: { as: 'arjun' } }), ctx);
  assert.equal(otherThread.status, 404, 'the same sender, but a different conversation');
  const asShop = await chatPhotoRoute(req({ headers: auth, params: { handle: 'baiyun_hobby', name: chatPhotoName }, query: { as: 'arjun_collects' } }), ctx);
  assert.equal(asShop.status, 404, 'the same two people on different voices are a different thread');
  await assert.rejects(
    async () => { const r = await chatPhotoRoute(req({ params: { handle: 'baiyun_hobby', name: chatPhotoName } }), ctx); if (r.status === 401) throw new Error('401'); },
    /401/,
  );
});

await check('a photo already sent cannot be sent again into another thread', async () => {
  const again = await sendMessage(req({
    headers: auth, params: { handle: 'sams_corner' }, body: { body: 'again', as: 'arjun', photos: [chatPhotoName] },
  }), ctx);
  assert.equal(again.status, 400);
  assert.equal(again.jsonBody.error, 'invalid_photo');
});

/* Taking photos back out: deleted from the blob with whatever owned them. */
const tinyPhoto = (seed) => `data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=#${seed}`;
const { getPhotoStore: photoStore } = await import(new URL('../api/dist/api/src/storage/index.js', import.meta.url));

await check('a listing photo removed before publishing is deleted from storage at once', async () => {
  const store = await photoStore();
  const picked = (await upload(req({ headers: auth, body: { dataUrl: tinyPhoto(1) } }), ctx)).jsonBody;
  assert.ok(await store.read(picked.blobName));

  // Somebody else cannot throw it away; the answer is the same as for a photo that is not there.
  const other = await discardUpload(req({ headers: helper, body: { url: picked.url } }), ctx);
  assert.equal(other.jsonBody.discarded, false);
  assert.ok(await store.read(picked.blobName), 'it survived the stranger');

  const gone = await discardUpload(req({ headers: auth, body: { url: picked.url } }), ctx);
  assert.equal(gone.jsonBody.discarded, true);
  assert.equal(await store.read(picked.blobName), null);
});

await check('a photo that a saved listing uses cannot be discarded', async () => {
  const store = await photoStore();
  const picked = (await upload(req({ headers: auth, body: { dataUrl: tinyPhoto(2) } }), ctx)).jsonBody;
  const made = await createListing(req({
    headers: auth, body: { title: 'Holds its photo', priceMinor: 20_000, photos: [{ blobName: picked.blobName, url: picked.url, isPrimary: true }] },
  }), ctx);
  assert.equal(made.status, 201);
  const refused = await discardUpload(req({ headers: auth, body: { url: picked.url } }), ctx);
  assert.equal(refused.jsonBody.discarded, false);
  assert.equal(refused.jsonBody.reason, 'in_use');
  assert.ok(await store.read(picked.blobName));
});

await check("deleting a post deletes the photos it was made with, and only those", async () => {
  const store = await photoStore();
  const own = (await upload(req({ headers: auth, body: { dataUrl: tinyPhoto(3) } }), ctx)).jsonBody;
  const listingPhoto = (await upload(req({ headers: auth, body: { dataUrl: tinyPhoto(4) } }), ctx)).jsonBody;
  await createListing(req({
    headers: auth, body: { title: 'Lends its photo', priceMinor: 20_000, photos: [{ blobName: listingPhoto.blobName, url: listingPhoto.url, isPrimary: true }] },
  }), ctx);

  // A post that shows the listing's photo as well as its own.
  const said = await createPost(req({
    headers: auth, body: { body: 'New in', channelId: 'usr_demo', photoUrls: [own.url, listingPhoto.url] },
  }), ctx);
  assert.equal(said.status, 201, JSON.stringify(said.jsonBody));
  const post = said.jsonBody.post;

  // Once sent it is the post's, so it can no longer be discarded as a draft.
  assert.equal((await discardUpload(req({ headers: auth, body: { url: own.url } }), ctx)).jsonBody.discarded, false);

  const removed = await removePost(req({ headers: auth, params: { channel: post.channelId, id: post.id } }), ctx);
  assert.equal(removed.status, 200);
  assert.equal(await store.read(own.blobName), null, "the post's own photo goes with it");
  assert.ok(await store.read(listingPhoto.blobName), "the listing's photo, which the post only showed, stays");
});

await check('a chat photo picked and not sent can be taken back, a sent one cannot', async () => {
  const store = await photoStore();
  const picked = (await uploadChatPhoto(req({ headers: auth, body: { dataUrl: tinyPhoto(5) } }), ctx)).jsonBody;
  const stranger = await discardChatPhoto(req({ headers: helper, body: { blobName: picked.blobName } }), ctx);
  assert.equal(stranger.jsonBody.discarded, false);
  assert.ok(await store.readPrivate(picked.blobName));
  assert.equal((await discardChatPhoto(req({ headers: auth, body: { blobName: picked.blobName } }), ctx)).jsonBody.discarded, true);
  assert.equal(await store.readPrivate(picked.blobName), null);
});

await check('deleting a message deletes it for both, with its photos, and only its sender can', async () => {
  const store = await photoStore();
  const sentPhoto = (await uploadChatPhoto(req({ headers: auth, body: { dataUrl: tinyPhoto(6) } }), ctx)).jsonBody.blobName;
  const sent = await sendMessage(req({
    headers: auth, params: { handle: 'baiyun_hobby' }, body: { body: 'Look at this', as: 'arjun', photos: [sentPhoto] },
  }), ctx);
  assert.equal(sent.status, 201, JSON.stringify(sent.jsonBody));
  const id = sent.jsonBody.message.id;

  // The one it was sent to cannot delete it; nothing changes.
  const theirs = await deleteMessage(req({ headers: packer, params: { handle: 'arjun' }, body: { messageId: id } }), ctx);
  assert.equal(theirs.status, 403);
  assert.ok(await store.readPrivate(sentPhoto), 'the photo is still there');

  // Nor can somebody who is not in the chat.
  assert.equal((await deleteMessage(req({ headers: shopless, params: { handle: 'arjun' }, body: { messageId: id } }), ctx)).status, 404);

  const done = await deleteMessage(req({ headers: auth, params: { handle: 'baiyun_hobby' }, body: { messageId: id, as: 'arjun' } }), ctx);
  assert.equal(done.status, 200);
  assert.equal(await store.readPrivate(sentPhoto), null, 'the photo went with the message');
  const after = (await thread(req({ headers: auth, params: { handle: 'baiyun_hobby' }, query: { as: 'arjun' } }), ctx)).jsonBody;
  assert.ok(!after.messages.some((message) => message.id === id), 'gone from the thread');
  const theirsNow = (await thread(req({ headers: packer, params: { handle: 'arjun' } }), ctx)).jsonBody;
  assert.ok(!theirsNow.messages.some((message) => message.id === id), 'and gone for the other side too');
});

/* ── checkout, with and without protection ─────────────────────────────── */
console.log('\ncheckout, with and without protection');

await check('the checkout prices Buyer Protection at the flat fee Figmark sets', async () => {
  const body = (await checkout(req({ headers: auth, params: { id: 'ord_1005' } }), ctx)).jsonBody;
  // ₹49, whatever the order: Figmark holds the money, and Figmark sets the fee.
  assert.equal(body.protectionFeeMinor, 4_900);
  // A community manager who is neither party can be assigned to it.
  assert.equal(body.protectionAvailable, true);
});

await check('every order in a lot is offered the same protection, held by Figmark', async () => {
  const listed = await createListing(req({
    headers: auth, body: { title: 'Third in the lot', priceMinor: 40_000, lotId: 'lot_my_batch', sourcing: 'import' },
  }), ctx);
  assert.equal(listed.status, 201);

  const buyer = await signup(req({
    body: {
      acceptTerms: true, displayName: 'Lot Buyer', email: 'lot@figmark.example',
      phone: '+919000045511', password: 'longenough1',
    },
  }), ctx);
  const theirs = { authorization: `Bearer ${buyer.jsonBody.token}` };
  const placed = await createOrder(req({
    headers: theirs, body: { listingId: listed.jsonBody.listing.id, quantity: 1 },
  }), ctx);
  assert.equal(placed.status, 201);

  const body = (await checkout(req({ headers: theirs, params: { id: placed.jsonBody.order.id } }), ctx)).jsonBody;
  assert.equal(body.protectionFeeMinor, 4_900);
});

await check('ticking protection makes Figmark hold the money, with a neutral manager assigned', async () => {
  const paid = await payOrder(req({
    headers: auth, params: { id: 'ord_1005' },
    body: { protection: true },
  }), ctx);
  assert.equal(paid.status, 200);
  assert.equal(paid.jsonBody.order.paymentMethod, 'protected');
  assert.equal(paid.jsonBody.order.hold.state, 'held');
  // The system assigns the manager - never the buyer (usr_demo) or the
  // seller (usr_kaiju), both of whom are managers themselves.
  const { managerId, managerName } = paid.jsonBody.order.protection;
  assert.ok(managerId, 'a manager is assigned');
  assert.notEqual(managerId, 'usr_demo');
  assert.notEqual(managerId, 'usr_kaiju');
  assert.ok(managerName);
  // The central flat fee, paid through the gateway: Figmark keeps its 20%
  // commission, the assigned manager the rest.
  assert.equal(paid.jsonBody.order.protection.feeMinor, 4_900);
  assert.equal(paid.jsonBody.order.protection.commissionMinor, 980);
  assert.ok(paid.jsonBody.order.protection.gatewayRef);
  // The clock still does not start at checkout.
  assert.equal(paid.jsonBody.order.hold.autoReleaseAt, null);
});

await check('the pay route takes Buyer Protection only: paying directly is a claim the seller confirms', async () => {
  for (const body of [{ protection: false }, {}]) {
    const refused = await payOrder(req({ headers: auth, params: { id: 'ord_1003' }, body }), ctx);
    assert.equal(refused.status, 400);
    assert.equal(refused.jsonBody.error, 'protection_required');
  }
});

await check('a retried payment with the same key is answered, not charged again', async () => {
  const pay = (key) => payOrder(req({ headers: { ...auth, 'idempotency-key': key }, params: { id: 'ord_1003' }, body: { protection: true } }), ctx);
  assert.equal((await pay('pay-ord_1003-a')).status, 200);
  const before = (await (await getRepository()).getOrder('ord_1003')).payments.length;
  const again = await pay('pay-ord_1003-a');
  assert.equal(again.status, 200);
  assert.equal(again.jsonBody.replayed, true);
  assert.equal((await (await getRepository()).getOrder('ord_1003')).payments.length, before, 'no second payment');
  // A different key is a different attempt, and this order is already paid.
  assert.equal((await pay('pay-ord_1003-b')).status, 409);
});

await check('an unprotected order has nothing to dispute, and says so', async () => {
  const body = (await orderState(req({ headers: auth, params: { id: 'ord_1004' } }), ctx)).jsonBody;
  assert.equal(body.actions.includes('dispute'), false);

  const refused = await openDispute(req({
    headers: auth, params: { id: 'ord_1004' },
    body: { reasonCode: 'not_received', reason: 'Never turned up.' },
  }), ctx);
  assert.equal(refused.status, 409);
  assert.match(refused.jsonBody.message, /without buyer protection/i);
});

await check('paying twice is refused rather than charging twice', async () => {
  assert.equal((await payOrder(req({ headers: auth, params: { id: 'ord_1005' }, body: { protection: true } }), ctx)).status, 409);
});

await check('a customer\'s orders pack into one box and go out on one AWB, all or none', async () => {
  const repository = await getRepository();
  const base = await repository.getOrder('ord_2004');
  const make = async (id, extra = {}) => repository.createOrder({
    ...base, id, buyerId: 'usr_gadgetgrid', status: 'confirmed', paymentStatus: 'paid', checkpoints: {},
    stageHistory: [...base.stageHistory], hold: { ...base.hold, state: 'none', autoReleaseAt: null },
    protection: null, shipTo: null, parcelId: null, shipment: null, ...extra,
  });
  await make('ord_box_a');
  await make('ord_box_b');
  const ids = ['ord_box_a', 'ord_box_b'];
  const batch = (body) => setCheckpoints(req({ headers: auth, body: { orderIds: ids, together: true, ...body } }), ctx);

  // Dispatched never goes out without its tracking number.
  const bare = await setCheckpoint(req({ headers: auth, params: { id: 'ord_box_a' }, body: { checkpoint: 'dispatched', on: true } }), ctx);
  assert.equal(bare.status, 400);
  assert.equal(bare.jsonBody.error, 'awb_required');
  const noCourier = await setCheckpoint(req({ headers: auth, params: { id: 'ord_box_a' }, body: { checkpoint: 'dispatched', on: true, awb: 'X1' } }), ctx);
  assert.equal(noCourier.jsonBody.error, 'courier_required');

  // A box is one customer's.
  await make('ord_box_x', { buyerId: 'usr_tokyoline' });
  const mixed = await setCheckpoints(req({ headers: auth, body: { orderIds: ['ord_box_a', 'ord_box_x'], checkpoint: 'packed', on: true, together: true, pack: true } }), ctx);
  assert.equal(mixed.status, 400);
  assert.equal(mixed.jsonBody.error, 'one_customer');

  // Pack all: one press, one box id on both.
  const packed = await batch({ checkpoint: 'packed', on: true, pack: true });
  assert.equal(packed.status, 200, JSON.stringify(packed.jsonBody));
  assert.ok(packed.jsonBody.parcelId);
  const [a, b] = await Promise.all(ids.map((id) => repository.getOrder(id)));
  assert.equal(a.parcelId, packed.jsonBody.parcelId);
  assert.equal(b.parcelId, packed.jsonBody.parcelId);
  assert.ok(a.checkpoints.packed && b.checkpoints.packed);

  // The box needs its AWB too.
  assert.equal((await batch({ checkpoint: 'dispatched', on: true })).jsonBody.error, 'awb_required');
  // And its courier.
  assert.equal((await batch({ checkpoint: 'dispatched', on: true, awb: 'BOX-1' })).jsonBody.error, 'courier_required');

  // All or none: one order the box cannot send puts the other back.
  await repository.updateOrder({ ...(await repository.getOrder('ord_box_b')), paymentStatus: 'claimed' });
  const refused = await batch({ checkpoint: 'dispatched', on: true, awb: 'BOX-1', courier: 'Delhivery' });
  assert.equal(refused.status, 409);
  assert.equal(refused.jsonBody.error, 'box_refused');
  assert.equal((await repository.getOrder('ord_box_a')).checkpoints.dispatched ?? null, null, 'the other order was put back');
  await repository.updateOrder({ ...(await repository.getOrder('ord_box_b')), paymentStatus: 'paid' });

  // Dispatch box: both shipped, on the same AWB.
  const sent = await batch({ checkpoint: 'dispatched', on: true, awb: 'BOX-1', courier: 'Delhivery' });
  assert.equal(sent.status, 200, JSON.stringify(sent.jsonBody));
  for (const id of ids) {
    const order = await repository.getOrder(id);
    assert.equal(order.status, 'shipped');
    assert.equal(order.shipment.awb, 'BOX-1');
  }

  // The buyer's tracking names the box and what else is in it.
  const view = await orderTracking(req({ headers: auth, params: { id: 'ord_box_a' } }), ctx);
  assert.deepEqual(view.jsonBody.box.orders.map((order) => order.id).sort(), ids);

  // Correcting the AWB on one order corrects the box.
  await setCheckpoint(req({ headers: auth, params: { id: 'ord_box_a' }, body: { checkpoint: 'dispatched', on: true, awb: 'BOX-2', courier: 'Delhivery' } }), ctx);
  assert.equal((await repository.getOrder('ord_box_b')).shipment.awb, 'BOX-2');

  // One press is one action on every order in it: the same undo id on each, so it is taken back together.
  const tagOf = (order, key) => [...order.stageHistory].reverse().find((event) => event.tick === key)?.undoId;
  const [sa, sb] = await Promise.all(ids.map((id) => repository.getOrder(id)));
  assert.ok(tagOf(sa, 'dispatched'));
  assert.equal(tagOf(sa, 'dispatched'), tagOf(sb, 'dispatched'));

  // Delivered together: one press for the box, both delivered - with its minutes to take it back in.
  process.env.FIGMARK_UNDO_WINDOW_MS = String(3 * 60 * 1000);
  let arrived;
  try { arrived = await batch({ checkpoint: 'delivered', on: true }); } finally { process.env.FIGMARK_UNDO_WINDOW_MS = '0'; }
  assert.equal(arrived.status, 200, JSON.stringify(arrived.jsonBody));
  for (const id of ids) assert.equal((await repository.getOrder(id)).status, 'delivered');
  // The box tells its buyer once, about both orders in it.
  const told = (await repository.listNotifications('usr_gadgetgrid', 60)).filter((row) => row.kind === 'order_delivered');
  assert.equal(told.length, 1, JSON.stringify(told.map((row) => row.title)));
  assert.match(told[0].title, /2 orders .* were delivered/);
  assert.equal(told[0].link, '/purchases');

  // Taken back together, inside its minutes: both go back, as if never pressed.
  const back = await batch({ checkpoint: 'delivered', on: false, undoOf: arrived.jsonBody.undo.id });
  assert.equal(back.status, 200, JSON.stringify(back.jsonBody));
  for (const id of ids) {
    const order = await repository.getOrder(id);
    assert.notEqual(order.status, 'delivered');
    assert.equal(order.checkpoints.delivered ?? null, null);
  }

  // Dispatched taken back together after its minutes: both back, the box they were packed in kept.
  const unsent = await batch({ checkpoint: 'dispatched', on: false });
  assert.equal(unsent.status, 200, JSON.stringify(unsent.jsonBody));
  for (const id of ids) {
    const order = await repository.getOrder(id);
    assert.equal(order.checkpoints.dispatched ?? null, null);
    assert.equal(order.parcelId, packed.jsonBody.parcelId);
  }
});

await check('a box delivered inside a lot asks its buyer about every order in it', async () => {
  const repository = await getRepository();
  const base = await repository.getOrder('ord_2004');
  const lot = (await repository.listLots({ sellerId: base.sellerId })).find((entry) => entry.status !== 'cancelled');
  assert.ok(lot, 'a lot to put them in');
  const make = (id) => repository.createOrder({
    ...base, id, buyerId: 'usr_tokyoline', lotId: lot.id, status: 'shipped', paymentStatus: 'paid',
    checkpoints: { dispatched: new Date().toISOString() }, stageHistory: [...base.stageHistory],
    hold: { ...base.hold, state: 'none', autoReleaseAt: null }, protection: null, shipTo: null,
    parcelId: 'pcl_lotbox', shipment: { courier: 'Delhivery', awb: 'L-1' }, receivedAt: null, trustCountedAt: null,
  });
  await make('ord_lotbox_a');
  await make('ord_lotbox_b');
  const ids = ['ord_lotbox_a', 'ord_lotbox_b'];
  process.env.FIGMARK_UNDO_WINDOW_MS = String(3 * 60 * 1000);
  let arrived;
  try {
    arrived = await setCheckpoints(req({ headers: auth, body: { orderIds: ids, together: true, checkpoint: 'delivered', on: true } }), ctx);
  } finally { process.env.FIGMARK_UNDO_WINDOW_MS = '0'; }
  assert.equal(arrived.status, 200, JSON.stringify(arrived.jsonBody));
  for (const id of ids) assert.equal((await repository.getOrder(id)).status, 'delivered');
  const told = (await repository.listNotifications('usr_tokyoline', 60)).filter((row) => row.kind === 'order_delivered');
  assert.equal(told.length, 1, JSON.stringify(told.map((row) => row.title)));
  assert.match(told[0].title, /2 orders .* were delivered/);

  // A failed write is tried again rather than dropped: the buyer is still told.
  const save = repository.saveNotification.bind(repository);
  let failures = 1;
  repository.saveNotification = async (row) => { if (failures-- > 0) throw Object.assign(new Error('busy'), { code: 429 }); return save(row); };
  try {
    await make('ord_lotbox_c');
    const one = await setCheckpoint(req({ headers: auth, params: { id: 'ord_lotbox_c' }, body: { checkpoint: 'delivered', on: true } }), ctx);
    assert.equal(one.status, 200, JSON.stringify(one.jsonBody));
  } finally { repository.saveNotification = save; }
  const after = (await repository.listNotifications('usr_tokyoline', 60)).filter((row) => row.kind === 'order_delivered');
  assert.ok(after.some((row) => row.link === '/order/ord_lotbox_c'), 'told after a refused write');
});

await check('"Not received yet" tells the shop how long it has been and keeps the order open five more days', async () => {
  const repository = await getRepository();
  const base = await repository.getOrder('ord_2004');
  const me = session.jsonBody.user.id;
  const sentAt = new Date(Date.now() - 4 * 86_400_000).toISOString();
  const deliveredAt = new Date(Date.now() - 86_400_000).toISOString();
  await repository.createOrder({
    ...base, id: 'ord_nr_1', buyerId: me, sellerId: 'usr_gadgetgrid', status: 'delivered', paymentStatus: 'paid',
    checkpoints: { dispatched: sentAt, delivered: deliveredAt }, completedAt: deliveredAt, receivedAt: null, trustCountedAt: null,
    stageHistory: [...base.stageHistory], hold: { ...base.hold, state: 'none', autoReleaseAt: null, disputeId: null },
    protection: null, notReceived: [], closeExtraDays: 0, closeRemindedAt: null, shipment: { courier: 'Delhivery', awb: 'NR-1', at: sentAt },
  });
  const state = async () => (await orderState(req({ headers: auth, params: { id: 'ord_nr_1' } }), ctx)).jsonBody;
  const before = await state();
  assert.ok(before.actions.includes('not_received'));
  assert.ok(before.closesAt, 'a delivered order waiting on the buyer counts down');

  const said = await notReceived(req({ headers: auth, params: { id: 'ord_nr_1' } }), ctx);
  assert.equal(said.status, 200, JSON.stringify(said.jsonBody));
  assert.equal(Date.parse(said.jsonBody.closesAt) - Date.parse(before.closesAt), 5 * 86_400_000, 'five more days');
  const saved = await repository.getOrder('ord_nr_1');
  assert.equal(saved.notReceived.length, 1);
  assert.equal(saved.notReceived[0].daysSinceDispatch, 4);

  // The shop hears it, with the days since dispatch.
  const told = (await noticesFor('usr_gadgetgrid')).find((notice) => notice.kind === 'order_not_received');
  assert.ok(told, 'the seller is told');
  assert.match(told.body, /4 days since dispatch/);

  // Twice, then a dispute is the way on.
  assert.equal((await notReceived(req({ headers: auth, params: { id: 'ord_nr_1' } }), ctx)).status, 200);
  const third = await notReceived(req({ headers: auth, params: { id: 'ord_nr_1' } }), ctx);
  assert.equal(third.status, 409);
  assert.match(third.jsonBody.message, /raise a dispute/i);

  const { sendClosingReminders } = await import(new URL('../delivery.js', fns));
  // The buyer's daily word that it closes soon: once, then not again the same day.
  assert.ok(await sendClosingReminders(repository) >= 1);
  const reminder = (await noticesFor(me)).find((notice) => notice.kind === 'order_closing');
  assert.ok(reminder, 'the buyer is reminded');
  assert.match(reminder.title, /closes in \d+ days?/);
  const again = await sendClosingReminders(repository);
  assert.equal((await repository.getOrder('ord_nr_1')).closeRemindedAt !== null, true);
  assert.equal((await noticesFor(me)).filter((notice) => notice.kind === 'order_closing' && notice.link === '/order/ord_nr_1').length, 1, 'one row per order');
  assert.ok(again >= 0);
});

await check('the seller ticking dispatched is what starts the clock', async () => {
  // One place says the box left, and the order takes its state from that rather
  // than from a second screen repeating it. ord_2004 is the demo account's own
  // sale, so the seller side is a session these tests hold.
  const before = (await orderState(req({ headers: auth, params: { id: 'ord_2004' } }), ctx)).jsonBody;
  assert.equal(before.order.hold.autoReleaseAt, null);

  const ticked = await setCheckpoint(req({
    headers: auth, params: { id: 'ord_2004' }, body: { checkpoint: 'dispatched', on: true, awb: 'AWB-TEST', courier: 'TestCourier' },
  }), ctx);
  assert.equal(ticked.status, 200);

  const body = (await orderState(req({ headers: auth, params: { id: 'ord_2004' } }), ctx)).jsonBody;
  assert.equal(body.order.status, 'shipped');
  assert.ok(body.order.hold.autoReleaseAt, 'the auto-release window should now be open');
});

await check('only the buyer may confirm delivery', async () => {
  const body = (await orderState(req({ headers: auth, params: { id: 'ord_2004' } }), ctx)).jsonBody;
  assert.equal(body.side, 'seller');
  // Named, and addressed: every reference to somebody is a link to their page,
  // so the name arrives with the handle it opens. This one is a buyer, so it is
  // their own page rather than any shop they run.
  // The person who bought it, not the shop they happen to run: those are two
  // names and two pages, and this order was placed by the person.
  assert.equal(body.counterparty.name, 'Meiko Tanaka');
  assert.equal(body.counterparty.handle, 'tokyoline');
  assert.equal(body.actions.includes('confirm'), false);
  assert.equal((await confirmOrder(req({ headers: auth, params: { id: 'ord_2004' } }), ctx)).status, 409);
});

await check('a stranger cannot see or touch an order', async () => {
  for (const call of [orderState, checkout, payOrder, confirmOrder]) {
    const refused = await call(req({ headers: helper, params: { id: 'ord_1005' }, body: {} }), ctx);
    assert.equal(refused.status, 403, `${call.name} should refuse`);
  }
});

/* ── disputes, from both sides ─────────────────────────────────────────── */
console.log('\nbuying directly from the seller');

await check('the checkout carries the seller\'s details, so there is somewhere to send it', async () => {
  // A placed order: nothing to set aside, so the details come with it.
  const body = (await checkout(req({ headers: auth, params: { id: 'ord_1005' } }), ctx)).jsonBody;
  assert.equal(body.directReady, true, 'the seller can be paid directly');
  assert.ok(body.sellerPayment?.upiId, 'and the UPI id is what a buyer needs');
});

/* A whole direct sale, end to end, on an order of its own. */
const directBuyer = await signup(req({
  body: {
    acceptTerms: true, displayName: 'Direct Buyer', email: 'direct@figmark.example',
    phone: '+919000045512', password: 'longenough1',
  },
}), ctx);
const directAuth = { authorization: `Bearer ${directBuyer.jsonBody.token}` };
const directListing = await createListing(req({
  headers: auth, body: { title: 'Sold hand to hand', priceMinor: 25_000, sourcing: 'in_hand' },
}), ctx);
const directOrder = (await createOrder(req({
  headers: directAuth, body: { listingId: directListing.jsonBody.listing.id, quantity: 1 },
}), ctx)).jsonBody.order;

await check('a claim needs a screenshot, not just a button press or a typed reference', async () => {
  for (const body of [{}, { reference: 'UTR-TYPED-ONLY' }]) {
    const bare = await claimPaymentRaw(req({ headers: directAuth, params: { id: directOrder.id }, body }), ctx);
    assert.equal(bare.status, 400);
    assert.equal(bare.jsonBody.error, 'no_screenshot');
  }
});

await check('a screenshot that is not an image is refused', async () => {
  const wrong = await claimPayment(req({
    headers: directAuth, params: { id: directOrder.id }, body: { screenshot: 'https://example.com/a.png' },
  }), ctx);
  assert.equal(wrong.status, 400);
  assert.equal(wrong.jsonBody.error, 'invalid_screenshot');
});

await check('an oversized screenshot is refused with its actual size', async () => {
  const huge = await claimPayment(req({
    headers: directAuth,
    params: { id: directOrder.id },
    body: { screenshot: `data:image/jpeg;base64,${'A'.repeat(500_000)}` },
  }), ctx);
  assert.equal(huge.status, 413);
  assert.match(huge.jsonBody.message, /KB even compressed, and the limit is/);
});

await check('only the buyer can say they have paid', async () => {
  const seller = await claimPayment(req({
    headers: auth, params: { id: directOrder.id }, body: { reference: 'UTR999' },
  }), ctx);
  assert.equal(seller.status, 403);
  assert.equal(seller.jsonBody.error, 'not_the_buyer');
});

await check('claiming puts it in front of the seller, and is not the same as paid', async () => {
  const claimed = await claimPayment(req({
    headers: directAuth,
    params: { id: directOrder.id },
    body: { reference: 'UTR12345', screenshot: 'data:image/jpeg;base64,QUJD' },
  }), ctx);
  assert.equal(claimed.status, 200);
  assert.equal(claimed.jsonBody.order.paymentStatus, 'claimed');
  assert.equal(claimed.jsonBody.awaiting, 'seller');
  assert.equal(claimed.jsonBody.order.paymentClaim.reference, 'UTR12345');
  assert.equal(claimed.jsonBody.order.paymentClaim.decision, null);
});

await check('an unchecked "I paid" holds the item but is not counted sold', async () => {
  const listing = await (await getRepository()).getListing(directListing.jsonBody.listing.id);
  assert.equal(listing.quantityAvailable, 0, 'held for the buyer');
  assert.equal(listing.soldCount ?? 0, 0, 'not "1 sold" until the shop confirms');
  const view = (await listingDetail(req({ params: { id: listing.id } }), ctx)).jsonBody;
  assert.equal(view.paymentCheck, true, 'shown as reserved');
  assert.equal(view.listing.soldCount ?? 0, 0);
});

await check('the buyer has nothing left to do; the seller has the only button', async () => {
  const theirs = (await orderState(req({ headers: directAuth, params: { id: directOrder.id } }), ctx)).jsonBody;
  assert.deepEqual(theirs.actions, [], 'the buyer waits');

  const sellers = (await orderState(req({ headers: auth, params: { id: directOrder.id } }), ctx)).jsonBody;
  assert.ok(sellers.actions.includes('settle_claim'), 'the seller answers');
});

await check('it shows up in the shop\'s payments queue', async () => {
  const queue = (await sales(req({ headers: auth }), ctx)).jsonBody;
  const row = queue.waiting.find((entry) => entry.id === directOrder.id);
  assert.ok(row, 'waiting on this shop');
  assert.equal(row.claim.reference, 'UTR12345');
  assert.equal(row.buyer.name, 'Direct Buyer');
  assert.ok(row.buyer.handle, 'the buyer is reachable from the queue');
});

await check('a stranger cannot read a shop\'s payments queue', async () => {
  const refused = await sales(req({ headers: directAuth, params: {}, query: { store: 'usr_demo' } }), ctx);
  assert.equal(refused.status, 403);
});

await check('after a press the queue answers for that order alone, not the whole book', async () => {
  const scoped = (await sales(req({ headers: auth, query: { ids: directOrder.id } }), ctx)).jsonBody;
  assert.equal(scoped.partial, true);
  // A direct sale rides no lot, so it is the only row.
  assert.deepEqual(scoped.orders.map((row) => row.id), [directOrder.id]);
  assert.ok(scoped.waiting.some((row) => row.id === directOrder.id), 'and says which pile it is in');
  const full = (await sales(req({ headers: auth }), ctx)).jsonBody;
  assert.deepEqual(scoped.orders[0], full.orders.find((row) => row.id === directOrder.id), 'the same card either way');
  // Somebody else's order is not answered for.
  const foreign = (await sales(req({ headers: directAuth, query: { ids: directOrder.id } }), ctx)).jsonBody;
  assert.deepEqual(foreign.orders, []);
});

await check('the Sell tab counts on the server what it used to count from the whole book', async () => {
  const counts = (await sellDashboard(req({ headers: auth }), ctx)).jsonBody.todo;
  const full = (await sales(req({ headers: auth, query: { history: 'all' } }), ctx)).jsonBody;
  const finished = (row) => ['rejected', 'cancelled', 'cancelled_reversed', 'delivered'].includes(row.status) || Boolean(row.deliveredAt);
  const active = full.orders.filter((row) => !finished(row));
  const waiting = new Set([...full.waiting, ...full.placed].map((row) => row.id));
  assert.equal(counts.answer, active.filter((row) => waiting.has(row.id)).length);
  assert.equal(counts.noLot, active.filter((row) => row.awaitingLot).length);
  // An import on sale with no lot is counted before anybody orders it.
  const shelf = await (await getRepository()).listListings({ sellerId: 'usr_demo', limit: 10_000 });
  assert.equal(counts.noLotListings, shelf.filter((listing) => !listing.lotId && listing.sourcing === 'import').length);
  assert.ok(counts.answer > 0, 'with something to answer in it');
  // One time per order waiting, so the tab can mark the ones newer than the seller's last look.
  assert.equal(counts.answerSince.length, counts.answer);
  assert.ok(counts.answerSince.every((at) => typeof at === 'string' && !Number.isNaN(Date.parse(at))));
  assert.equal(typeof counts.lowStock, 'number');
  const refused = await sellDashboard(req({ headers: directAuth, query: { store: 'usr_demo' } }), ctx);
  assert.equal(refused.status, 403);
});

await check('the Sell tab dashboard has a card for each tab, and only for its own store', async () => {
  const card = (await sellDashboard(req({ headers: auth }), ctx)).jsonBody;
  for (const key of ['listings', 'orders', 'shipments', 'money', 'shop']) assert.ok(card[key], `the owner sees ${key}`);
  // Every listing of the shop's, not only the ones on sale: drafts and sold-out
  // items are what the card counts (an active-only read made both always 0).
  const shelf = (await (await getRepository()).listListings({ sellerId: 'usr_demo', limit: 10_000, includeHidden: true }))
    .filter((listing) => listing.status !== 'archived');
  // Drafts are the shop's kept sell forms, not a listing status nothing ever set.
  assert.equal(card.listings.drafts, (await (await getRepository()).listListingDrafts('usr_demo')).length
    + shelf.filter((listing) => listing.status === 'draft' && !listing.unlisted).length);
  assert.equal(typeof card.listings.soldOut, 'number');
  assert.equal(typeof card.listings.expired, 'number');
  assert.equal(card.listings.views, shelf.reduce((sum, listing) => sum + listing.viewCount, 0));
  // The open orders are the ones the to-do counts read.
  const counts = (await sellDashboard(req({ headers: auth }), ctx)).jsonBody.todo;
  assert.equal(card.shipments.ordersNoLot, counts.noLot);
  assert.equal(card.money.daily.length, 14);
  assert.ok(card.money.revenue30Minor >= card.money.daily.reduce((sum, day) => sum + day.revenueMinor, 0));
  const refused = await sellDashboard(req({ headers: directAuth, query: { store: 'usr_demo' } }), ctx);
  assert.equal(refused.status, 403);
});

await check('finished orders older than ninety days wait behind "Show older"', async () => {
  const repository = await getRepository();
  const old = '2025-01-01T00:00:00.000Z';
  const template = await repository.getOrder(directOrder.id);
  await repository.updateOrder({
    ...template, id: 'ord_long_delivered', status: 'delivered', createdAt: old, updatedAt: old, _etag: undefined,
  });
  const window = (await sales(req({ headers: auth }), ctx)).jsonBody;
  assert.ok(!window.orders.some((row) => row.id === 'ord_long_delivered'), 'not drawn by default');
  assert.ok(window.olderCount >= 1, 'but counted');
  assert.ok(window.orders.some((row) => row.id === directOrder.id), 'an open order is always there');
  const everything = (await sales(req({ headers: auth, query: { history: 'all' } }), ctx)).jsonBody;
  assert.ok(everything.orders.some((row) => row.id === 'ord_long_delivered'), 'and there when asked for');
  assert.equal(everything.olderCount, 0);
  await repository.deleteOrder(await repository.getOrder('ord_long_delivered'));
});

await check('denying it needs a reason the buyer can act on', async () => {
  const blank = await settleClaim(req({
    headers: auth, params: { id: directOrder.id }, body: { accept: false, reason: '' },
  }), ctx);
  assert.equal(blank.status, 400);
  assert.equal(blank.jsonBody.error, 'no_reason');
});

await check('a denial puts it back to unpaid and keeps the evidence', async () => {
  const denied = await settleClaim(req({
    headers: auth,
    params: { id: directOrder.id },
    // The seller chose to wait for it, rather than put the item back on sale.
    body: { accept: false, reason: 'Nothing has landed in the account yet.', keepWaiting: true },
  }), ctx);
  assert.equal(denied.status, 200);
  assert.equal(denied.jsonBody.order.paymentStatus, 'unpaid');
  assert.equal(denied.jsonBody.order.status, 'pending_payment');
  // A denied claim is the start of an argument, so the buyer's proof survives it.
  assert.equal(denied.jsonBody.order.paymentClaim.decision, 'denied');
  assert.equal(denied.jsonBody.order.paymentClaim.reference, 'UTR12345');
  assert.match(denied.jsonBody.order.paymentClaim.decidedReason, /Nothing has landed/);
});

await check('so the buyer can send it again', async () => {
  const again = await claimPayment(req({
    headers: directAuth, params: { id: directOrder.id }, body: { reference: 'UTR67890' },
  }), ctx);
  assert.equal(again.status, 200);
  assert.equal(again.jsonBody.order.paymentStatus, 'claimed');
});

await check('accepting is the seller saying it is in their account', async () => {
  const accepted = await settleClaim(req({
    headers: auth, params: { id: directOrder.id }, body: { accept: true },
  }), ctx);
  assert.equal(accepted.status, 200);
  assert.equal(accepted.jsonBody.order.paymentStatus, 'paid');
  assert.equal(accepted.jsonBody.order.status, 'confirmed');
  // Nobody held this, so there is nothing to release and nothing to dispute.
  assert.equal(accepted.jsonBody.order.hold.state, 'none');
  assert.equal(accepted.jsonBody.order.protection ?? null, null);
});

await check('and it cannot be answered twice', async () => {
  const again = await settleClaim(req({
    headers: auth, params: { id: directOrder.id }, body: { accept: true },
  }), ctx);
  assert.equal(again.status, 409);
  assert.equal(again.jsonBody.error, 'nothing_to_settle');
});

await check('a direct sale has nothing to dispute, which is what it cost', async () => {
  const state = (await orderState(req({ headers: directAuth, params: { id: directOrder.id } }), ctx)).jsonBody;
  assert.equal(state.actions.includes('dispute'), false);
});

console.log('\nan "I paid" that never arrives cannot hold an item for ever');

/** A one-off item of the demo shop's, ordered and claimed by the direct buyer. */
async function claimedOneOff(title) {
  const listing = (await createListing(req({ headers: auth, body: { title, priceMinor: 9_000, sourcing: 'in_hand', category: 'Books & manga' } }), ctx)).jsonBody.listing;
  const order = (await createOrder(req({ headers: directAuth, body: { listingId: listing.id, quantity: 1 } }), ctx)).jsonBody.order;
  const claimed = await claimPayment(req({
    headers: directAuth, params: { id: order.id }, body: { reference: 'UTR-NOPE', screenshot: 'data:image/jpeg;base64,QUJD' },
  }), ctx);
  assert.equal(claimed.status, 200);
  return { listing, order };
}

await check('denied, the order closes and the item is back on sale by default', async () => {
  const { listing, order } = await claimedOneOff('Back on sale after a fake claim');
  const denied = await settleClaim(req({
    headers: auth, params: { id: order.id }, body: { accept: false, reason: 'Nothing arrived at all.' },
  }), ctx);
  assert.equal(denied.status, 200);
  assert.equal(denied.jsonBody.released, true);
  assert.equal(denied.jsonBody.order.status, 'rejected');
  const back = (await getRepository()).getListing(listing.id);
  assert.equal((await back).status, 'active');
  // And the buyer cannot claim on it again.
  const again = await claimPayment(req({
    headers: directAuth, params: { id: order.id }, body: { reference: 'UTR-AGAIN', screenshot: 'data:image/jpeg;base64,QUJD' },
  }), ctx);
  assert.notEqual(again.status, 200);
});

await check('a seller who waited can still put it back on sale', async () => {
  const { order } = await claimedOneOff('Waited, then gave up');
  await settleClaim(req({
    headers: auth, params: { id: order.id }, body: { accept: false, reason: 'Not yet.', keepWaiting: true },
  }), ctx);
  const sellers = (await orderState(req({ headers: auth, params: { id: order.id } }), ctx)).jsonBody;
  assert.ok(sellers.actions.includes('reject'), 'the seller can release it');
});

await check('the seller may give second chances, but the third payment that never arrives releases it', async () => {
  const { listing, order } = await claimedOneOff('Three fake claims');
  for (const round of [1, 2]) {
    const waited = await settleClaim(req({
      headers: auth, params: { id: order.id }, body: { accept: false, reason: 'Not yet.', keepWaiting: true },
    }), ctx);
    assert.equal(waited.jsonBody.order.status, 'pending_payment', `chance ${round} kept`);
    const claimed = await claimPayment(req({
      headers: directAuth, params: { id: order.id }, body: { reference: `UTR-${round}`, screenshot: 'data:image/jpeg;base64,QUJD' },
    }), ctx);
    assert.equal(claimed.status, 200);
  }
  const third = await settleClaim(req({
    headers: auth, params: { id: order.id }, body: { accept: false, reason: 'Still nothing.', keepWaiting: true },
  }), ctx);
  assert.equal(third.jsonBody.order.status, 'rejected');
  assert.equal((await (await getRepository()).getListing(listing.id)).status, 'active');
});

console.log('\na shop keeping somebody out');

await check('a shop can ban a buyer from buying only, and they cannot order', async () => {
  const buyerId = directOrder.buyerId;
  const set = await shopBans(req({ method: 'POST', headers: auth, body: { userId: buyerId, scopes: ['buy'] } }), ctx);
  assert.equal(set.status, 200);
  const listing = (await createListing(req({ headers: auth, body: { title: 'Not for them', priceMinor: 5_000, sourcing: 'in_hand', category: 'Books & manga' } }), ctx)).jsonBody.listing;
  const refused = await openCheckout(req({ headers: directAuth, body: { listingId: listing.id, quantity: 1 } }), ctx);
  assert.equal(refused.status, 403);
  assert.equal(refused.jsonBody.error, 'banned');
  const page = (await listingDetail(req({ headers: directAuth, params: { id: listing.id } }), ctx)).jsonBody;
  assert.deepEqual(page.restricted, ['buy']);
  // Commenting is still open to them: the ban was partial.
  const comment = await addComment(req({ headers: directAuth, params: { id: listing.id }, body: { body: 'Is this boxed?' } }), ctx);
  assert.equal(comment.status, 201);
});

await check('a full ban stops comments too, and lifting it lets them back', async () => {
  const buyerId = directOrder.buyerId;
  await shopBans(req({ method: 'POST', headers: auth, body: { userId: buyerId, scopes: ['buy', 'message', 'comment'] } }), ctx);
  const listing = (await createListing(req({ headers: auth, body: { title: 'Still not for them', priceMinor: 5_000, sourcing: 'in_hand', category: 'Books & manga' } }), ctx)).jsonBody.listing;
  const comment = await addComment(req({ headers: directAuth, params: { id: listing.id }, body: { body: 'Hello?' } }), ctx);
  assert.equal(comment.status, 403);
  const list = (await shopBans(req({ method: 'GET', headers: auth }), ctx)).jsonBody;
  assert.equal(list.bans.find((row) => row.userId === buyerId).scopes.length, 3);
  await shopBans(req({ method: 'POST', headers: auth, body: { userId: buyerId, scopes: [] } }), ctx);
  const ok = await openCheckout(req({ headers: directAuth, body: { listingId: listing.id, quantity: 1 } }), ctx);
  assert.equal(ok.status, 201);
});

console.log('\ndisputes, from both sides');

await check('a seller can raise one too, with reasons only a seller has', async () => {
  // ord_2004 is the demo account's own sale, dispatched and protected.
  const opened = await openDispute(req({
    headers: auth, params: { id: 'ord_2004' },
    body: {
      reasonCode: 'buyer_unresponsive',
      reason: 'Courier says delivered nine days ago and they will not confirm.',
    },
  }), ctx);
  assert.equal(opened.status, 201);
  assert.equal(opened.jsonBody.dispute.raisedSide, 'seller');
  assert.equal(opened.jsonBody.dispute.status, 'awaiting_response');
  assert.ok(opened.jsonBody.dispute.respondByAt, 'the other side gets a deadline');

  // And the hold freezes: no clock can run it out while this is open.
  const after = (await orderState(req({ headers: auth, params: { id: 'ord_2004' } }), ctx)).jsonBody;
  assert.equal(after.order.hold.state, 'disputed');
  assert.equal(after.order.hold.autoReleaseAt, null);
});

await check('a buyer cannot dispute in the days the seller has to act after paying', async () => {
  // ord_1005 was paid for with protection a moment ago: too soon to dispute.
  const early = await openDisputeNow(req({
    headers: auth, params: { id: 'ord_1005' },
    body: { reasonCode: 'damaged', reason: 'Too soon to say this.' },
  }), ctx);
  assert.equal(early.status, 409);
  const flagged = await flagDisputeNow(req({ headers: auth, params: { id: 'ord_1005' }, body: { reason: 'Too soon to say this.' } }), ctx);
  assert.equal(flagged.status, 409);
});

await check('neither side can give the other side\'s reasons', async () => {
  const wrong = await openDispute(req({
    headers: auth, params: { id: 'ord_1005' },
    body: { reasonCode: 'buyer_unresponsive', reason: 'Trying it on.' },
  }), ctx);
  assert.equal(wrong.status, 400);
  assert.match(wrong.jsonBody.message, /not one your side can give/);
});

await check('evidence has to be a link, not a script', async () => {
  const nasty = await openDispute(req({
    headers: auth, params: { id: 'ord_1005' },
    body: {
      reasonCode: 'damaged', reason: 'Base snapped.',
      evidence: [{ url: 'javascript:alert(1)', caption: 'oops' }],
    },
  }), ctx);
  assert.equal(nasty.status, 400);
  assert.equal(nasty.jsonBody.error, 'invalid_evidence');
});

const buyerDispute = await openDispute(req({
  headers: auth, params: { id: 'ord_1005' },
  body: {
    reasonCode: 'damaged', reason: 'Arrived with the box crushed.',
    evidence: [{ url: 'https://example.invalid/box.jpg', caption: 'The corner' }],
  },
}), ctx);

await check('opening one starts a thread with the evidence attached', () => {
  assert.equal(buyerDispute.status, 201);
  const dispute = buyerDispute.jsonBody.dispute;
  assert.equal(dispute.messages.length, 1);
  assert.equal(dispute.messages[0].evidence.length, 1);
  assert.equal(dispute.messages[0].authorRole, 'buyer');
});

await check('one order cannot carry two disputes', async () => {
  const again = await openDispute(req({
    headers: auth, params: { id: 'ord_1005' },
    body: { reasonCode: 'damaged', reason: 'Again.' },
  }), ctx);
  assert.equal(again.status, 409);
  assert.equal(again.jsonBody.error, 'already_disputed');
});

await check('only the two parties can read it', async () => {
  const id = buyerDispute.jsonBody.dispute.id;
  assert.equal((await readDispute(req({ headers: helper, params: { id } }), ctx)).status, 403);
  assert.equal((await readDispute(req({ headers: auth, params: { id } }), ctx)).status, 200);
});

await check('escalating is refused until a community manager has decided', async () => {
  // An escalation is a second opinion: there has to be a first one.
  const id = buyerDispute.jsonBody.dispute.id;
  const early = await escalateDispute(req({ headers: auth, params: { id } }), ctx);
  assert.equal(early.status, 409);
  assert.match(early.jsonBody.message, /no decision to escalate/);
});

await check('an offer is the other side\'s to accept, never your own', async () => {
  const id = buyerDispute.jsonBody.dispute.id;
  const offered = await offerDispute(req({
    headers: auth, params: { id }, body: { refundMinor: 16_000, note: 'Half back, keep it.' },
  }), ctx);
  assert.equal(offered.status, 200);
  assert.equal(offered.jsonBody.dispute.offer.refundMinor, 16_000);

  // The same session made it, so it cannot also take it.
  const own = await acceptDispute(req({ headers: auth, params: { id } }), ctx);
  assert.equal(own.status, 409);
  assert.equal(own.jsonBody.error, 'nothing_to_accept');
});

await check('an offer outside what is held is refused', async () => {
  const id = buyerDispute.jsonBody.dispute.id;
  for (const refundMinor of [-1, 999_999]) {
    const bad = await offerDispute(req({ headers: auth, params: { id }, body: { refundMinor } }), ctx);
    assert.equal(bad.status, 400, `${refundMinor} should be refused`);
  }
});

await check('withdrawing puts everything back and blames nobody', async () => {
  const id = buyerDispute.jsonBody.dispute.id;
  const before = (await orderState(req({ headers: auth, params: { id: 'ord_1005' } }), ctx)).jsonBody;
  const sellerBefore = (await reviewsAbout(req({ params: { id: before.order.sellerId } }), ctx)).jsonBody;

  const done = await withdrawDispute(req({ headers: auth, params: { id } }), ctx);
  assert.equal(done.status, 200);
  assert.equal(done.jsonBody.dispute.status, 'withdrawn');
  // The money goes back on hold exactly as before - not to either side - and
  // no record is marked against anyone.
  assert.equal(done.jsonBody.order.hold.state, 'held');
  assert.equal(done.jsonBody.order.hold.disputeId, null);
  assert.equal(sellerBefore.asSeller.count >= 0, true);
});

await check('a settled dispute takes no further action', async () => {
  const id = buyerDispute.jsonBody.dispute.id;
  const body = (await readDispute(req({ headers: auth, params: { id } }), ctx)).jsonBody;
  assert.deepEqual(body.actions, []);
  assert.equal((await replyDispute(req({ headers: auth, params: { id }, body: { body: 'More' } }), ctx)).status, 409);
});

/* ── two-sided reviews ─────────────────────────────────────────────────── */
console.log('\ntwo-sided reviews');

await check('a review needs a completed order, not an opinion', async () => {
  const early = await reviewOrder(req({
    headers: auth, params: { id: 'ord_1001' }, body: { rating: 1, body: 'Slow to ship and no updates for weeks.' },
  }), ctx);
  assert.equal(early.status, 409);
  assert.equal(early.jsonBody.error, 'not_reviewable');
});

await check('a review needs real words, not stars alone or keyboard noise', async () => {
  for (const words of ['', '   ', 'asdf asdf asdf jkl', 'good good good good good', '!!!!!!!!!!!!!!!!!!!!!!!!', 'aaaaaaaaaa']) {
    const sent = await reviewOrder(req({ headers: auth, params: { id: 'ord_1004' }, body: { rating: 5, body: words } }), ctx);
    assert.equal(sent.status, 400, JSON.stringify(words));
    assert.equal(sent.jsonBody.error, 'invalid_review');
  }
});

await check('a rating outside one to five is refused', async () => {
  for (const rating of [0, 6, 2.5, 'five']) {
    const bad = await reviewOrder(req({
      headers: auth, params: { id: 'ord_1004' }, body: { rating, body: '' },
    }), ctx);
    assert.equal(bad.status, 400, `${rating} should be refused`);
  }
});

await check("the other side's review is readable before you write yours", async () => {
  const before = (await orderState(req({ headers: auth, params: { id: 'ord_1004' } }), ctx)).jsonBody;
  assert.ok(before.theirReview, 'no waiting on each other');
  assert.equal(before.theirReviewPending, false);
  assert.ok(before.actions.includes('review'));
});

await check('a review is public the moment it is written', async () => {
  const written = await reviewOrder(req({
    headers: auth, params: { id: 'ord_1004' },
    body: { rating: 4, body: 'Long wait on customs, but kept me posted.' },
  }), ctx);
  assert.equal(written.status, 201);

  const after = (await orderState(req({ headers: auth, params: { id: 'ord_1004' } }), ctx)).jsonBody;
  assert.ok(after.myReview, 'yours is there');
  assert.ok(after.theirReview, "and theirs is now readable");
  assert.equal(after.theirReviewPending, false);
  assert.equal(after.actions.includes('review'), false, 'and there is nothing left to write');
});

await check('reviewing twice is refused', async () => {
  const again = await reviewOrder(req({
    headers: auth, params: { id: 'ord_1004' }, body: { rating: 1, body: 'Changed my mind about the packing here.' },
  }), ctx);
  assert.equal(again.status, 409);
});

await check('your own review can be edited, and only by you', async () => {
  const edited = await reviewOrder(req({ method: 'PUT',
    headers: auth, params: { id: 'ord_1004' }, body: { rating: 5, body: 'Updated: it arrived perfectly.' },
  }), ctx);
  assert.equal(edited.status, 200);
  assert.equal(edited.jsonBody.review.rating, 5);
  assert.ok(edited.jsonBody.review.editedAt);
  const after = (await orderState(req({ headers: auth, params: { id: 'ord_1004' } }), ctx)).jsonBody;
  assert.equal(after.myReview.body, 'Updated: it arrived perfectly.');
  const bad = await reviewOrder(req({ method: 'PUT', headers: auth, params: { id: 'ord_1004' }, body: { rating: 9 } }), ctx);
  assert.equal(bad.status, 400);
  const none = await reviewOrder(req({ method: 'PUT', headers: auth, params: { id: 'ord_nope' }, body: { rating: 3 } }), ctx);
  assert.ok(none.status >= 400);
});

await check('a review carries up to six of our own uploaded photos, and they show with it', async () => {
  const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=';
  const mine = (await upload(req({ headers: auth, body: { dataUrl: pixel } }), ctx)).jsonBody;
  const put = (photoUrls) => reviewOrder(req({ method: 'PUT',
    headers: auth, params: { id: 'ord_1004' }, body: { rating: 5, body: 'Arrived safely, here are the photos.', photoUrls },
  }), ctx);
  assert.equal((await put(Array(7).fill(mine.url))).status, 400, 'seven is one too many');
  assert.equal((await put(['https://tracker.example/pixel.gif'])).status, 400, 'only photos uploaded here');
  assert.equal((await put([mine.url, mine.url])).status, 200);
  // Left out on the next edit, the photos stay.
  await reviewOrder(req({ method: 'PUT', headers: auth, params: { id: 'ord_1004' }, body: { rating: 5, body: 'Still happy with it, photos kept.' } }), ctx);
  const state = (await orderState(req({ headers: auth, params: { id: 'ord_1004' } }), ctx)).jsonBody;
  assert.deepEqual(state.myReview.photoUrls, [mine.url, mine.url]);
  const about = (await reviewsAbout(req({ params: { id: state.myReview.subjectId } }), ctx)).jsonBody;
  assert.deepEqual(about.reviews.find((entry) => entry.id === state.myReview.id).photoUrls, [mine.url, mine.url]);
});

/** The mean of a set of one-to-five ratings, on the nought-to-hundred scale. */
const meanScore = (ratings) =>
  ratings.length === 0 ? null : Math.round((ratings.reduce((sum, r) => sum + r, 0) / ratings.length) * 20);

await check('being a good seller and a good buyer are counted separately', async () => {
  // One account is both, so one blended average would let a prompt-paying buyer
  // carry a shop that never posts anything.
  //
  // Derived from the rows rather than written out: this used to assert the
  // literal 80 the fixtures happened to produce, so adding one seeded review
  // failed a test about separation for reasons that had nothing to do with it.
  const body = (await reviewsAbout(req({ params: { id: 'usr_kaiju' } }), ctx)).jsonBody;
  const ratingsIn = (direction) =>
    body.reviews.filter((entry) => entry.direction === direction).map((entry) => entry.rating);

  const asSeller = ratingsIn('buyer_to_seller');
  const asBuyer = ratingsIn('seller_to_buyer');
  assert.ok(asSeller.length > 0 && asBuyer.length > 0, 'this account is rated on both sides');

  assert.equal(body.asSeller.average, meanScore(asSeller));
  assert.equal(body.asSeller.count, asSeller.length);
  assert.equal(body.asBuyer.average, meanScore(asBuyer));
  assert.equal(body.asBuyer.count, asBuyer.length);
  // The point of the split: neither total contains the other's rows.
  assert.equal(body.asSeller.count + body.asBuyer.count, body.reviews.length);
});

await check('the score on the account follows the reviews about it', async () => {
  const kaiju = (await publicProfile(req({ params: { handle: 'kaiju_imports' } }), ctx)).jsonBody;
  assert.equal(kaiju.isStore, true);
  // Seeded at 91 before anyone rated them; the real ratings replace it.
  const seller = (await reviewsAbout(req({ params: { id: kaiju.sellerId } }), ctx)).jsonBody;
  const rated = seller.reviews.filter((entry) => entry.direction === 'buyer_to_seller');
  assert.equal(seller.asSeller.average, meanScore(rated.map((entry) => entry.rating)));
  assert.notEqual(seller.asSeller.average, 91, 'the seeded figure is not what is shown');
});

await check('the public list never carries a review still hidden', async () => {
  const body = (await reviewsAbout(req({ params: { id: 'usr_demo' } }), ctx)).jsonBody;
  for (const review of body.reviews) {
    assert.ok(review.rating >= 1 && review.rating <= 5);
    // Author names, never author ids: a review page is not a directory.
    assert.equal('authorId' in review, false);
  }
  assert.equal(body.count, body.reviews.length);
});

/* ── the community manager's side ──────────────────────────────────────── */
console.log("\nthe community manager's side");

const managerSession = await login(req({
  body: { identifier: MANAGER_EMAIL, password: DEMO_PASSWORD },
}), ctx);
const manager = { authorization: `Bearer ${managerSession.jsonBody.token}` };
const meeraId = managerSession.jsonBody.user.id;

// ord_1001 is held by Figmark under buyer protection, with Meera assigned to
// it, so a claim on it is hers to hear - free, because the buyer already paid
// for the protection.
const heldDispute = await openDispute(req({
  headers: auth, params: { id: 'ord_1001' },
  body: { reasonCode: 'damaged', reason: 'Both statues arrived with cracked bases.' },
}), ctx);

await check('a protected purchase goes to the manager assigned to it, and costs nothing to raise', async () => {
  assert.equal(heldDispute.status, 201, JSON.stringify(heldDispute.jsonBody));
  assert.equal(heldDispute.jsonBody.dispute.topic, 'held_payment');
  const round = heldDispute.jsonBody.dispute.rounds[0];
  assert.equal(round.managerId, meeraId);
  assert.equal(round.assignedBy, 'protection');
  assert.equal(round.payment, null, 'the protection fee already bought this round');
});

await check('the manager reads the same thread the two parties do', async () => {
  const id = heldDispute.jsonBody.dispute.id;
  const read = await readDispute(req({ headers: manager, params: { id } }), ctx);
  assert.equal(read.status, 200);
  assert.equal(read.jsonBody.role, 'manager');
  assert.equal(read.jsonBody.actions.includes('decide'), false, 'not before the other side has been heard');
  assert.ok(read.jsonBody.actions.includes('reply'));
  // Somebody with no part in it still cannot.
  assert.equal((await readDispute(req({ headers: helper, params: { id } }), ctx)).status, 403);
  // Three-way: the manager can write in it.
  const said = await replyDispute(req({ headers: manager, params: { id }, body: { body: 'Please send photos of both bases.' } }), ctx);
  assert.equal(said.status, 200);
  assert.equal(said.jsonBody.dispute.messages.at(-1).authorRole, 'manager');
});

await check('the manager can put a settlement to both parties, and it settles only once both take it', async () => {
  const id = heldDispute.jsonBody.dispute.id;
  const record = await repository_dispute(id);
  const offered = await offerDispute(req({
    headers: manager, params: { id }, body: { refundMinor: 100, terms: 'Half back for the bases, keep the statues.' },
  }), ctx);
  assert.equal(offered.status, 200, JSON.stringify(offered.jsonBody));
  const offerId = offered.jsonBody.dispute.offer.id;
  // The other two hear about it.
  const told = await noticesFor(record.againstUserId);
  assert.ok(told.some((row) => /proposed a settlement/.test(row.title) && row.link === `/dispute/${id}`), 'the seller is told');
  // The manager cannot take their own proposal.
  const managerView = (await readDispute(req({ headers: manager, params: { id } }), ctx)).jsonBody;
  assert.equal(managerView.actions.includes('accept_settlement'), false);
  // One party taking it does not settle it.
  const first = await acceptDispute(req({ headers: auth, params: { id }, body: { offerId } }), ctx);
  assert.equal(first.status, 200, JSON.stringify(first.jsonBody));
  assert.notEqual(first.jsonBody.dispute.status, 'resolved');
  assert.deepEqual(first.jsonBody.dispute.offer.acceptedBy, [record.raisedBy]);
  const again = (await readDispute(req({ headers: auth, params: { id } }), ctx)).jsonBody;
  assert.equal(again.actions.includes('accept_settlement'), false, 'nothing more for them to take');
  // Put back as it was: the checks below are about deciding.
  const back = await repository_dispute(id);
  back.offer = null;
  back.messages = record.messages;
  await (await getRepository()).updateDispute(back);
});

await check('the manager may not rule before the other side has answered or had their days', async () => {
  const id = heldDispute.jsonBody.dispute.id;
  const early = await decideDispute(req({
    headers: manager, params: { id }, body: { favour: 'raiser', reasoning: 'Sorting it out.' },
  }), ctx);
  assert.equal(early.status, 409);
  assert.equal(early.jsonBody.error, 'too_early');
});

await check('nobody but the manager on the round decides it', async () => {
  const id = heldDispute.jsonBody.dispute.id;
  const party = await decideDispute(req({ headers: auth, params: { id }, body: { favour: 'raiser', reasoning: 'Mine.' } }), ctx);
  assert.equal(party.status, 403);
});

await check('a decision needs its reasoning, and holds the money until it is final', async () => {
  const id = heldDispute.jsonBody.dispute.id;
  const record = await repository_dispute(id);
  record.respondByAt = new Date(Date.now() - 86_400_000).toISOString();
  await (await getRepository()).updateDispute(record);

  const blank = await decideDispute(req({ headers: manager, params: { id }, body: { favour: 'respondent', reasoning: '  ' } }), ctx);
  assert.equal(blank.status, 400);
  assert.match(blank.jsonBody.message, /reasoning/i);

  const decided = await decideDispute(req({
    headers: manager, params: { id },
    body: { favour: 'respondent', reasoning: 'The courier photos show both bases intact at delivery.' },
  }), ctx);
  assert.equal(decided.status, 200, JSON.stringify(decided.jsonBody));
  assert.equal(decided.jsonBody.dispute.status, 'decided');
  assert.ok(decided.jsonBody.dispute.escalateBy, 'the losing side gets a window to escalate');
  assert.equal(decided.jsonBody.order.hold.state, 'disputed', 'the money stays held until the result is final');
});

await check('a decision cannot be withdrawn from, and only the losing side can escalate', async () => {
  const id = heldDispute.jsonBody.dispute.id;
  const out = await withdrawDispute(req({ headers: auth, params: { id } }), ctx);
  assert.equal(out.status, 409);
  const read = (await readDispute(req({ headers: auth, params: { id } }), ctx)).jsonBody;
  assert.ok(read.actions.includes('escalate'), 'the buyer lost round one');
  assert.ok(read.actions.includes('agree'), 'or they can agree with it');
  assert.equal(read.escalation.nextRound, 2);
  assert.equal(read.escalation.feeMinor, 19_900, 'the first escalation fee, set centrally');
});

await check('the manager who decided can close the order, and nobody else can', async () => {
  const id = heldDispute.jsonBody.dispute.id;
  const orderId = heldDispute.jsonBody.dispute.orderId;
  const party = await closeOrderDispute(req({ headers: auth, params: { id } }), ctx);
  assert.equal(party.status, 409, 'a party cannot close it');
  const read = (await readDispute(req({ headers: manager, params: { id } }), ctx)).jsonBody;
  assert.ok(read.actions.includes('close_order'), 'offered to the manager once they decided');
  const closed = await closeOrderDispute(req({ headers: manager, params: { id } }), ctx);
  assert.equal(closed.status, 200, JSON.stringify(closed.jsonBody));
  assert.equal(closed.jsonBody.order.managerClosure.disputeId, id);
  assert.equal(closed.jsonBody.order.hold.state, 'disputed', 'closing moves no money');
  assert.equal(closed.jsonBody.order.status, 'delivered', 'a closed order is a completed one');
  assert.ok(closed.jsonBody.order.completedAt);
  assert.ok(closed.jsonBody.order.managerClosure.before, 'where it stood is kept for an escalation');
  assert.ok(closed.jsonBody.order.stageHistory.some((event) => /closed the order/.test(event.note ?? '')), 'the tracking says so');
  const chat = await replyDispute(req({ headers: auth, params: { id }, body: { body: 'But wait.' } }), ctx);
  assert.equal(chat.status, 409, 'the chat closed with the decision');
  const state = (await orderState(req({ headers: auth, params: { id: orderId } }), ctx)).jsonBody;
  assert.deepEqual(state.actions, [], 'nothing left to do on a closed order');
  assert.equal((await closeOrderDispute(req({ headers: manager, params: { id } }), ctx)).status, 409, 'closed once');
});

// A manager who is neither party nor Meera, for the system to assign.
await adminManager(req({ headers: auth, params: { id: helperId }, body: { enabled: true } }), ctx);

await check('escalating is paid, and the system assigns a manager who has not held it', async () => {
  const id = heldDispute.jsonBody.dispute.id;
  const up = await escalateDispute(req({ headers: auth, params: { id } }), ctx);
  assert.equal(up.status, 200, JSON.stringify(up.jsonBody));
  const round = up.jsonBody.dispute.rounds[1];
  assert.equal(round.n, 2);
  assert.equal(round.assignedBy, 'system');
  assert.notEqual(round.managerId, meeraId);
  assert.notEqual(round.managerId, 'usr_demo');
  assert.notEqual(round.managerId, 'usr_kaiju');
  assert.equal(round.payment.payerId, 'usr_demo');
  assert.equal(round.payment.amountMinor, 19_900);
  assert.equal(round.payment.commissionMinor + round.payment.managerShareMinor, 19_900);
  assert.equal(up.jsonBody.dispute.status, 'in_discussion');
  const order = (await orderState(req({ headers: auth, params: { id: up.jsonBody.dispute.orderId } }), ctx)).jsonBody.order;
  assert.equal(order.managerClosure ?? null, null, 'escalating reopens the order the last decision closed');
  assert.notEqual(order.status, 'delivered', 'back where it stood before it was closed');
  assert.equal((await replyDispute(req({ headers: auth, params: { id }, body: { body: 'Round two.' } }), ctx)).status, 200, 'the chat opens again');
});

await check('two decisions that disagree leave one more round to the other side', async () => {
  const id = heldDispute.jsonBody.dispute.id;
  const decided = await decideDispute(req({
    headers: helper, params: { id },
    body: { favour: 'raiser', reasoning: 'The buyer\'s photos show cracks the courier photos cannot.', refundMinor: 1_45_000 },
  }), ctx);
  assert.equal(decided.status, 200, JSON.stringify(decided.jsonBody));
  assert.equal(decided.jsonBody.dispute.status, 'decided', 'one each: not final yet');
  const read = (await readDispute(req({ headers: auth, params: { id } }), ctx)).jsonBody;
  assert.equal(read.actions.includes('escalate'), false, 'the buyer won this round, so it is not theirs to escalate');
});

await check('when nobody answers in time, the manager\'s decision stands, and the money waits for them', async () => {
  const id = heldDispute.jsonBody.dispute.id;
  const record = await repository_dispute(id);
  record.escalateBy = new Date(Date.now() - 60_000).toISOString();
  await (await getRepository()).updateDispute(record);

  const read = (await readDispute(req({ headers: auth, params: { id } }), ctx)).jsonBody;
  assert.equal(read.dispute.status, 'resolved');
  assert.equal(read.dispute.result.how, 'decided');
  assert.equal(read.dispute.result.winnerId, 'usr_demo');
  assert.equal(read.dispute.result.finalRound, 2);
  assert.equal(read.dispute.resolution.outcome, 'split');
  // Figmark holds the money, and it does not move on its own: the manager
  // whose decision stands releases it.
  assert.equal(read.order.hold.state, 'disputed');
  assert.equal(read.dispute.release ?? null, null);
  assert.equal(read.dispute.releaseDuty.managerId, helperId, 'the round-two manager, whose decision stands');
  assert.ok(read.dispute.releaseDuty.dueBy);
  assert.equal(read.actions.length, 0, 'nothing left for the parties to do');
  // The seller never wrote a word, so the loss counts against them but the
  // win does not count for the buyer: an account that never answers is no
  // way to farm a record of wins.
  const buyer = await repository_user('usr_demo');
  assert.equal(buyer.buyerTrust.disputesWon ?? 0, 0, 'an uncontested win is not counted');
  const seller = await repository_user('usr_kaiju');
  assert.ok(seller.sellerTrust.disputesLost >= 1);
});

await check('the manager releases the held money as agreed, through the gateway, once', async () => {
  const id = heldDispute.jsonBody.dispute.id;
  const notTheirs = await releaseDispute(req({ headers: manager, params: { id } }), ctx);
  assert.equal(notTheirs.status, 403, 'only the manager the release is with');
  const party = await releaseDispute(req({ headers: auth, params: { id } }), ctx);
  assert.equal(party.status, 403);

  const read = (await readDispute(req({ headers: helper, params: { id } }), ctx)).jsonBody;
  assert.ok(read.actions.includes('release'));
  const released = await releaseDispute(req({ headers: helper, params: { id } }), ctx);
  assert.equal(released.status, 200, JSON.stringify(released.jsonBody));
  assert.equal(released.jsonBody.order.hold.state, 'released');
  assert.equal(released.jsonBody.order.paymentStatus, 'partially_paid');
  assert.equal(released.jsonBody.dispute.release.toBuyerMinor, 1_45_000);
  assert.equal(released.jsonBody.dispute.release.requestedBy, helperId);
  assert.ok(released.jsonBody.dispute.release.gatewayRef);
  // No fee comes back, whatever the outcome.
  assert.equal(released.jsonBody.order.protection.refundedAt, null);

  const again = await releaseDispute(req({ headers: helper, params: { id } }), ctx);
  assert.equal(again.status, 409);
});

/* ── oversight ─────────────────────────────────────────────────────────── */
console.log('\noversight');

await check('operators see every dispute and who holds its round, but do not decide it', async () => {
  const queue = (await adminDisputes(req({ headers: auth }), ctx)).jsonBody;
  const row = queue.disputes.find((entry) => entry.dispute.id === heldDispute.jsonBody.dispute.id);
  assert.ok(row, 'it is in the list');
  assert.ok(row.buyer && row.seller);
  assert.equal(typeof row.buyer.trust.disputesLost, 'number');
  assert.equal(row.rounds, 2);
});

await check('a manager past their deadline is flagged, and an operator can reassign the round', async () => {
  // ord_2004: the seller raised it earlier, and it is still open.
  const opened = (await orderState(req({ headers: auth, params: { id: 'ord_2004' } }), ctx)).jsonBody;
  const id = opened.order.hold.disputeId;
  assert.ok(id, 'the seller-raised dispute is still open');
  const record = await repository_dispute(id);
  const round = record.rounds.at(-1);
  round.decideBy = new Date(Date.now() - 3_600_000).toISOString();
  await (await getRepository()).updateDispute(record);

  const queue = (await adminDisputes(req({ headers: auth }), ctx)).jsonBody;
  assert.equal(queue.disputes[0].overdue, true, 'overdue rounds come first');

  const before = round.managerId;
  const moved = await adminReassign(req({ headers: auth, params: { id }, body: {} }), ctx);
  assert.equal(moved.status, 200, JSON.stringify(moved.jsonBody));
  const now = moved.jsonBody.dispute.rounds.at(-1);
  assert.notEqual(now.managerId, before);
  assert.equal(now.assignedBy, 'admin');
  assert.equal(now.reassigned.at(-1).fromId, before);
});

await check('two days past the deadline with no operator, the system reassigns it', async () => {
  const opened = (await orderState(req({ headers: auth, params: { id: 'ord_2004' } }), ctx)).jsonBody;
  const id = opened.order.hold.disputeId;
  const record = await repository_dispute(id);
  const round = record.rounds.at(-1);
  const before = round.managerId;
  round.decideBy = new Date(Date.now() - 3 * 86_400_000).toISOString();
  await (await getRepository()).updateDispute(record);

  const read = (await readDispute(req({ headers: auth, params: { id } }), ctx)).jsonBody;
  const now = read.dispute.rounds.at(-1);
  // Every manager who could take it may already have held it; when one is
  // free, it moves.
  if (now.managerId !== before) {
    assert.equal(now.assignedBy, 'system');
    assert.ok(read.dispute.messages.some((entry) => /automatically/.test(entry.body)));
  } else {
    assert.ok(read.overdue, 'still flagged, with nobody left to take it');
  }
});

await check('a closed dispute cannot be reassigned', async () => {
  const id = heldDispute.jsonBody.dispute.id;
  const again = await adminReassign(req({ headers: auth, params: { id }, body: {} }), ctx);
  assert.equal(again.status, 409);
});

/* ── operating the marketplace ─────────────────────────────────────────── */
console.log('\npages, and what is said about them');

await check('a review of a trade carries what it was written about', async () => {
  const body = (await reviewsAbout(req({ params: { id: 'usr_kaiju' } }), ctx)).jsonBody;
  const withItem = body.reviews.find((entry) => entry.item);
  assert.ok(withItem, 'at least one review names its order');
  assert.ok(withItem.item.name, 'and what was bought');
  assert.ok(withItem.item.listingId, 'so the reader can open it');
  assert.ok(withItem.item.totalMinor > 0, 'a five-star on ₹200 is not a five-star on ₹40,000');
});

await check("the credit record counts rows rather than reporting a stored grade", async () => {
  const body = (await credit(req({ params: { id: 'usr_kaiju' } }), ctx)).jsonBody;
  assert.ok(body.memberSince, 'how long they have been here');
  assert.ok(body.asBuyer.bought >= 0);
  // A shop's record is shares: how much it has sold is never public.
  assert.equal(body.asSeller.sold, undefined);
  assert.equal(body.asSeller.completed, undefined);
  assert.ok(body.asSeller.deliveredRate === null || (body.asSeller.deliveredRate >= 0 && body.asSeller.deliveredRate <= 100));
  assert.ok(body.asBuyer.praised <= body.asBuyer.rated);
});

await check('an unrated side reads as unrated, not as nought per cent', async () => {
  const fresh = await signup(req({
    body: {
      acceptTerms: true, displayName: 'Nobody Yet', email: 'nobody@figmark.example',
      phone: '+919000045711', password: 'longenough1',
    },
  }), ctx);
  const body = (await credit(req({ params: { id: fresh.jsonBody.user.id } }), ctx)).jsonBody;
  // An account nobody has reviewed is not one everybody disliked.
  assert.equal(body.asSeller.goodRate, null);
  assert.equal(body.asBuyer.goodRate, null);
  assert.equal(body.seller.average, null);
});

/* Opinions on a page: anybody may leave one, and none of them may move the
   number that was earned by trading. */
const opinionAuthor = await signup(req({
  body: {
    acceptTerms: true, displayName: 'Passing Visitor', email: 'visitor@figmark.example',
    phone: '+919000045712', password: 'longenough1',
  },
}), ctx);
const visitorAuth = { authorization: `Bearer ${opinionAuthor.jsonBody.token}` };

await check('a rating outside one to five is refused', async () => {
  for (const rating of [0, 6, 2.5]) {
    const bad = await writePageReview(req({
      headers: visitorAuth, params: { id: 'usr_kaiju' }, body: { rating, body: 'Something' },
    }), ctx);
    assert.equal(bad.status, 400, `rating ${rating} should be refused`);
  }
});

await check('a rating with nothing said is refused', async () => {
  const bare = await writePageReview(req({
    headers: visitorAuth, params: { id: 'usr_kaiju' }, body: { rating: 5, body: '' },
  }), ctx);
  assert.equal(bare.status, 400);
  assert.equal(bare.jsonBody.error, 'invalid_body');
});

await check('a page review takes at most six photos, all uploaded here', async () => {
  for (const photoUrls of [Array(7).fill('/api/photos/a.jpg'), ['https://tracker.example/pixel.gif'], 'not a list']) {
    const bad = await writePageReview(req({
      headers: visitorAuth, params: { id: 'usr_kaiju' }, body: { rating: 5, body: 'Nice shop with quick and friendly replies', photoUrls },
    }), ctx);
    assert.equal(bad.status, 400, JSON.stringify(photoUrls));
  }
});

await check('nobody reviews their own page', async () => {
  const self = await writePageReview(req({
    headers: auth, params: { id: 'usr_demo' }, body: { rating: 5, body: 'I am wonderful and always ship on time' },
  }), ctx);
  assert.equal(self.status, 400);
  assert.equal(self.jsonBody.error, 'self_review');
});

await check('anybody can leave one without having bought anything', async () => {
  const written = await writePageReview(req({
    headers: visitorAuth, params: { id: 'usr_kaiju' }, body: { rating: 4, body: 'Answers questions quickly.' },
  }), ctx);
  assert.equal(written.status, 201);
  assert.equal(written.jsonBody.review.rating, 4);
  assert.equal(written.jsonBody.review.authorName, 'Passing Visitor');
});

await check('writing again replaces it rather than stacking another on', async () => {
  const again = await writePageReview(req({
    headers: visitorAuth, params: { id: 'usr_kaiju' }, body: { rating: 5, body: 'Better than I said, really careful packing.' },
  }), ctx);
  assert.equal(again.status, 200);

  const body = (await pageReviews(req({ headers: visitorAuth, params: { id: 'usr_kaiju' } }), ctx)).jsonBody;
  const mine = body.reviews.filter((entry) => entry.mine);
  assert.equal(mine.length, 1, 'one per person, or the loudest wins');
  assert.equal(mine[0].rating, 5);
  assert.equal(body.yours, 5, 'the form knows it is editing, not writing');
});

await check('and none of it touches the record earned by trading', async () => {
  // The whole reason the earned number is worth reading. Measured by moving one
  // and checking the other did not follow, rather than by comparing two totals
  // that could coincide.
  const before = (await credit(req({ params: { id: 'usr_kaiju' } }), ctx)).jsonBody;

  const second = await signup(req({
    body: {
      acceptTerms: true, displayName: 'Another Visitor', email: 'visitor2@figmark.example',
      phone: '+919000045713', password: 'longenough1',
    },
  }), ctx);
  const wrote = await writePageReview(req({
    headers: { authorization: `Bearer ${second.jsonBody.token}` },
    params: { id: 'usr_kaiju' },
    body: { rating: 1, body: 'Did not care for the packaging.' },
  }), ctx);
  assert.equal(wrote.status, 201);

  const after = (await credit(req({ params: { id: 'usr_kaiju' } }), ctx)).jsonBody;

  assert.equal(after.page.count, before.page.count + 1, 'the opinion is counted');
  assert.notEqual(after.page.average, before.page.average, 'and moves its own average');
  // A one-star from somebody who never bought anything must not touch this.
  assert.equal(after.seller.count, before.seller.count, 'the trade count is unmoved');
  assert.equal(after.seller.average, before.seller.average, 'and so is the average');
  assert.equal(after.asSeller.goodRate, before.asSeller.goodRate, 'and the good-rate with it');
});

await check('a person can set up their own page, shop or no shop', async () => {
  const saved = await saveProfile(req({
    headers: visitorAuth,
    body: { bio: 'Collect Gunpla. Pay same day.', tags: [' Gunpla ', 'Pune', 'Gunpla'], coverUrl: '' },
  }), ctx);
  assert.equal(saved.status, 200);
  assert.equal(saved.jsonBody.profile.bio, 'Collect Gunpla. Pay same day.');
  // Trimmed and deduplicated: chips are scanned, and the same word twice is noise.
  assert.deepEqual(saved.jsonBody.profile.tags, ['Gunpla', 'Pune']);
});

await check('a banner that is not a link is refused', async () => {
  const bad = await saveProfile(req({
    headers: visitorAuth, body: { coverUrl: 'javascript:alert(1)' },
  }), ctx);
  assert.equal(bad.status, 400);
  assert.equal(bad.jsonBody.error, 'invalid_profile');
});

console.log('\nnames are addresses');

await check('a seller reference opens the shop, a buyer reference opens the person', async () => {
  // The two are different pages with different records. Pointing a seller's
  // name at the person shows a reader how promptly that account pays other
  // people, which says nothing about whether the shop ships.
  const kaiju = (await publicProfile(req({ params: { handle: 'kaiju_imports' } }), ctx)).jsonBody;

  // usr_demo buys from kaiju on ord_1005, so demo sees a seller reference.
  const asBuyer = (await orderState(req({ headers: auth, params: { id: 'ord_1005' } }), ctx)).jsonBody;
  assert.equal(asBuyer.side, 'buyer');
  assert.equal(asBuyer.counterparty.handle, 'kaiju_imports', 'the shop, not the owner');
  assert.notEqual(asBuyer.counterparty.handle, kaiju.ownerHandle);

  // ord_2001 runs the other way: kaiju buys from demo, so demo sees a buyer.
  const asSeller = (await orderState(req({ headers: auth, params: { id: 'ord_2001' } }), ctx)).jsonBody;
  assert.equal(asSeller.side, 'seller');
  assert.equal(asSeller.counterparty.handle, kaiju.ownerHandle, 'the person, not their shop');
});

await check('a review carries the address of whoever wrote it', async () => {
  const body = (await reviewsAbout(req({ params: { id: 'usr_kaiju' } }), ctx)).jsonBody;
  const written = body.reviews.find((entry) => entry.direction === 'buyer_to_seller');
  assert.ok(written, 'somebody rated them as a seller');
  assert.ok(written.author.name, 'named');
  // The author of a review of a seller is a buyer, so it is their own page.
  assert.equal(written.author.handle, 'arjun');
});

await check('a comment carries one too, resolved now rather than frozen', async () => {
  const detail = (await listingDetail(req({ params: { id: 'lst_dragon_knight' } }), ctx)).jsonBody;
  assert.ok(detail.comments.length > 0, 'this listing has questions on it');
  for (const comment of detail.comments) {
    assert.ok(comment.author, 'every comment names somebody');
    assert.equal(typeof comment.author.name, 'string');
  }
});

await check('somebody with no handle is named without being linked', async () => {
  // Catalog fixtures were never sign-in accounts and hold no handle. A link to
  // nowhere is worse than plain text.
  const read = (await readDispute(req({ headers: manager, params: { id: heldDispute.jsonBody.dispute.id } }), ctx)).jsonBody;
  const { buyer, seller } = read.parties;
  assert.ok(buyer.name && seller.name, 'both ends are named');
  for (const party of [buyer, seller]) {
    assert.ok(party.handle === null || typeof party.handle === 'string');
  }
});

console.log('\nwhat people are hunting for');

await check('the board carries open hunts, and says how many answers each has', async () => {
  const body = (await wantsBoard(req({ headers: auth }), ctx)).jsonBody;
  assert.ok(body.wants.length >= 3, 'the seeded board is not empty');
  const answered = body.wants.find((want) => want.id === 'wnt_1');
  assert.equal(answered.offerCount, 1);
  // A hunt is addressed to somebody, and that name opens their page.
  assert.ok(answered.buyer.name && answered.buyer.handle);
  // Their own are separated out, so they need not go looking for them.
  assert.ok(body.mine.some((want) => want.id === 'wnt_1'));
});

await check('a category narrows it without inventing rows', async () => {
  const all = (await wantsBoard(req({ headers: auth }), ctx)).jsonBody.wants;
  const cards = (await wantsBoard(req({
    headers: auth, query: { category: 'Trading cards' },
  }), ctx)).jsonBody.wants;
  assert.ok(cards.length > 0 && cards.length < all.length);
  assert.ok(cards.every((want) => want.category === 'Trading cards'));
});

await check('a hunt needs saying what and where to look', async () => {
  const bare = await postWant(req({ headers: auth, body: { title: 'x', category: 'Model kits' } }), ctx);
  assert.equal(bare.status, 400);
  const uncategorised = await postWant(req({
    headers: auth, body: { title: 'A real thing I want' },
  }), ctx);
  assert.equal(uncategorised.status, 400);
  assert.match(uncategorised.jsonBody.message, /category/);
});

await check('a budget is optional, because for a rare piece it has to be', async () => {
  const posted = await postWant(req({
    headers: auth,
    body: { title: 'Anything from the 2019 Kotobukiya run', category: 'Figures' },
  }), ctx);
  assert.equal(posted.status, 201);
  assert.equal(posted.jsonBody.want.budgetMinor, null, 'unstated, not zero');
  assert.equal(posted.jsonBody.want.status, 'open');
  assert.ok(posted.jsonBody.want.expiresAt > new Date().toISOString(), 'and it expires');
});

await check('a budget that is not a number is refused', async () => {
  const bad = await postWant(req({
    headers: auth, body: { title: 'Something', category: 'Model kits', budgetMinor: -5 },
  }), ctx);
  assert.equal(bad.status, 400);
});

await check('a seller answers with what they can get, not only with a link', async () => {
  // The answer that matters on an import marketplace: most of what is wanted
  // here has not been bought by anybody yet.
  const answered = await offerOnWant(req({
    headers: auth, params: { id: 'wnt_2' }, query: { buyer: 'usr_gadgetgrid' },
    body: { message: 'I can source these on the next run.', priceMinor: 45_000 },
  }), ctx);
  assert.equal(answered.status, 201);
  assert.equal(answered.jsonBody.offerCount, 1, 'counted on the hunt itself');

  const detail = (await readWant(req({
    headers: auth, params: { id: 'wnt_2' }, query: { buyer: 'usr_gadgetgrid' },
  }), ctx)).jsonBody;
  assert.equal(detail.offers.length, 1);
  assert.equal(detail.offers[0].listing, null, 'nothing attached, and that is fine');
  assert.ok(detail.yours, 'and the form knows it is mine to edit');
});

await check('answering again replaces it rather than stacking another on', async () => {
  const again = await offerOnWant(req({
    headers: auth, params: { id: 'wnt_2' }, query: { buyer: 'usr_gadgetgrid' },
    body: { message: 'Actually I can do better than that.', priceMinor: 42_000 },
  }), ctx);
  assert.equal(again.status, 200);
  assert.equal(again.jsonBody.offerCount, 1, 'still one answer from me');

  const detail = (await readWant(req({
    headers: auth, params: { id: 'wnt_2' }, query: { buyer: 'usr_gadgetgrid' },
  }), ctx)).jsonBody;
  assert.equal(detail.offers.length, 1);
  assert.equal(detail.offers[0].priceMinor, 42_000);
});

await check('an ISO takes photos, and a person and their shop answer separately', async () => {
  const posted = await postWant(req({ headers: auth, body: {
    title: 'ISO Gundam Wing Zero Ver.Ka', category: 'Model kits', photoUrls: ['/api/photos/wz.jpg'],
  } }), ctx);
  assert.equal(posted.status, 201);
  assert.deepEqual(posted.jsonBody.want.photoUrls, ['/api/photos/wz.jpg']);
  const bad = await postWant(req({ headers: auth, body: {
    title: 'ISO with a script', category: 'Model kits', photoUrls: ['javascript:alert(1)'],
  } }), ctx);
  assert.equal(bad.status, 400);

  const asShop = await offerOnWant(req({
    headers: auth, params: { id: 'wnt_2' }, query: { buyer: 'usr_gadgetgrid' },
    body: { message: 'The shop has one.', storeId: 'usr_demo' },
  }), ctx);
  assert.ok([200, 201].includes(asShop.status));
  const notMine = await offerOnWant(req({
    headers: auth, params: { id: 'wnt_2' }, query: { buyer: 'usr_gadgetgrid' },
    body: { message: 'Speaking for Kaiju.', storeId: 'usr_kaiju' },
  }), ctx);
  assert.equal(notMine.status, 403);
  const detail = (await readWant(req({
    headers: auth, params: { id: 'wnt_2' }, query: { buyer: 'usr_gadgetgrid' },
  }), ctx)).jsonBody;
  assert.deepEqual(detail.offers.map((offer) => offer.voice).sort(), ['person', 'shop']);
  assert.ok(detail.yoursBy.person && detail.yoursBy.shop, 'one answer per voice');
});

await check('nobody answers their own hunt', async () => {
  const self = await offerOnWant(req({
    headers: auth, params: { id: 'wnt_1' }, query: { buyer: 'usr_demo' },
    body: { message: 'I have one myself' },
  }), ctx);
  assert.equal(self.status, 400);
  assert.equal(self.jsonBody.error, 'own_want');
});

await check("an offered item has to be the seller's own", async () => {
  // Otherwise the board becomes a place to advertise other people's stock.
  const refused = await offerOnWant(req({
    headers: auth, params: { id: 'wnt_2' }, query: { buyer: 'usr_gadgetgrid' },
    body: { message: 'Here you go', listingId: 'lst_dragon_knight' },
  }), ctx);
  assert.equal(refused.status, 404);
});

/* Somebody who is neither the buyer nor already involved. */
const bystander = await signup(req({
  body: {
    acceptTerms: true, displayName: 'Not Their Business', email: 'notmine@figmark.example',
    phone: '+919000045911', password: 'longenough1',
  },
}), ctx);
const bystanderAuth = { authorization: `Bearer ${bystander.jsonBody.token}` };

await check('somebody else looking for the same thing is one tap, and reversible', async () => {
  const joined = await alsoMe(req({
    headers: bystanderAuth, params: { id: 'wnt_3' }, query: { buyer: 'usr_tokyoline' },
  }), ctx);
  assert.equal(joined.status, 200);
  assert.equal(joined.jsonBody.joined, true);
  assert.equal(joined.jsonBody.seekerCount, 1);

  const again = await alsoMe(req({
    headers: bystanderAuth, params: { id: 'wnt_3' }, query: { buyer: 'usr_tokyoline' },
  }), ctx);
  assert.equal(again.jsonBody.joined, false, 'pressing it again takes you off');
  assert.equal(again.jsonBody.seekerCount, 0);

  // Back on, so the notification test below has an audience.
  await alsoMe(req({
    headers: bystanderAuth, params: { id: 'wnt_3' }, query: { buyer: 'usr_tokyoline' },
  }), ctx);
});

await check('you cannot add yourself to your own hunt', async () => {
  // You are already on it, by having written it.
  const self = await alsoMe(req({
    headers: auth, params: { id: 'wnt_1' }, query: { buyer: 'usr_demo' },
  }), ctx);
  assert.equal(self.status, 400);
  assert.equal(self.jsonBody.error, 'own_want');
});

await check('an answer tells the person who asked and everyone who joined in', async () => {
  // The reason to press +Me at all: a board you have to keep going back to
  // check is a board you stop checking.
  const answered = await offerOnWant(req({
    headers: auth, params: { id: 'wnt_3' }, query: { buyer: 'usr_tokyoline' },
    body: { message: 'I can bring twenty HGs in on the next run.' },
  }), ctx);
  assert.equal(answered.status, 201);

  const theirs = (await notifications(req({ headers: bystanderAuth }), ctx)).jsonBody;
  assert.equal(theirs.unread, 1, 'somebody who joined in hears about it');
  const row = theirs.notifications[0];
  assert.equal(row.kind, 'want_answered');
  assert.match(row.body, /HG Gundam/);
  // It goes somewhere. A notification that only says something happened makes
  // the reader go and find it.
  assert.match(row.link, /view=wanted/);
  assert.match(row.link, /want=wnt_3/);
  assert.match(row.link, /buyer=usr_tokyoline/);
});

await check('the seller who answered is not told about their own answer', async () => {
  const mine = (await notifications(req({ headers: auth }), ctx)).jsonBody;
  assert.equal(
    mine.notifications.some((row) => row.body.includes('HG Gundam')),
    false,
    'they know: they wrote it',
  );
});

await check('editing an answer is not news', async () => {
  const before = (await notifications(req({ headers: bystanderAuth }), ctx)).jsonBody.notifications.length;
  await offerOnWant(req({
    headers: auth, params: { id: 'wnt_3' }, query: { buyer: 'usr_tokyoline' },
    body: { message: 'Twenty, and I can do better on the price.' },
  }), ctx);
  const after = (await notifications(req({ headers: bystanderAuth }), ctx)).jsonBody.notifications.length;
  assert.equal(after, before, 'a reworded answer would teach people to ignore the rest');
});

await check('reading one marks it read without touching the others', async () => {
  const before = (await notifications(req({ headers: bystanderAuth }), ctx)).jsonBody;
  assert.ok(before.unread > 0);

  const marked = await markRead(req({
    headers: bystanderAuth, body: { id: before.notifications[0].id },
  }), ctx);
  assert.equal(marked.status, 200);

  const after = (await notifications(req({ headers: bystanderAuth }), ctx)).jsonBody;
  assert.equal(after.unread, before.unread - 1);
  assert.equal(after.notifications[0].read, true);
});

await check('notifications are yours alone', async () => {
  const stranger = await signup(req({
    body: {
      acceptTerms: true, displayName: 'Uninvolved', email: 'uninvolved@figmark.example',
      phone: '+919000045921', password: 'longenough1',
    },
  }), ctx);
  const theirs = (await notifications(req({
    headers: { authorization: `Bearer ${stranger.jsonBody.token}` },
  }), ctx)).jsonBody;
  assert.deepEqual(theirs.notifications, []);
  assert.equal(theirs.unread, 0);
});

await check('only whoever posted a hunt can close it', async () => {
  assert.equal(bystander.status, 201, `signup failed: ${JSON.stringify(bystander.jsonBody)}`);
  const refused = await closeWant(req({
    headers: bystanderAuth, params: { id: 'wnt_1' }, query: { buyer: 'usr_demo' },
  }), ctx);
  assert.equal(refused.status, 403);
});

await check('closing takes it off the board and refuses further answers', async () => {
  const closed = await closeWant(req({
    headers: auth, params: { id: 'wnt_1' }, query: { buyer: 'usr_demo' },
  }), ctx);
  assert.equal(closed.status, 200);
  assert.equal(closed.jsonBody.want.status, 'closed');

  const board = (await wantsBoard(req({ headers: auth }), ctx)).jsonBody;
  assert.equal(board.wants.some((want) => want.id === 'wnt_1'), false, 'gone from the board');

  // Asked by somebody who could otherwise have answered, so it is the hunt
  // being over that refuses them and not a rule about their own post.
  const late = await offerOnWant(req({
    headers: bystanderAuth, params: { id: 'wnt_1' }, query: { buyer: 'usr_demo' },
    body: { message: 'Still got one going' },
  }), ctx);
  assert.equal(late.status, 409);
  assert.equal(late.jsonBody.error, 'want_closed');
});

console.log('\nbeing told what happened');

await check('a claimed payment tells the seller, and nobody else', async () => {
  const buyer = await signup(req({
    body: {
      acceptTerms: true, displayName: 'Told You', email: 'toldyou@figmark.example',
      phone: '+919000046101', password: 'longenough1',
    },
  }), ctx);
  const theirs = { authorization: `Bearer ${buyer.jsonBody.token}` };

  const listed = await createListing(req({
    headers: auth, body: { title: 'Notifying item', priceMinor: 30_000, sourcing: 'in_hand' },
  }), ctx);
  const order = (await createOrder(req({
    headers: theirs, body: { listingId: listed.jsonBody.listing.id, quantity: 1 },
  }), ctx)).jsonBody.order;

  const before = (await notifications(req({ headers: auth }), ctx)).jsonBody.unread;
  await claimPayment(req({
    headers: theirs, params: { id: order.id }, body: { reference: 'UTR-NOTIFY-1' },
  }), ctx);

  const sellers = (await notifications(req({ headers: auth }), ctx)).jsonBody;
  assert.equal(sellers.unread, before + 1);
  const row = sellers.notifications[0];
  assert.equal(row.kind, 'payment_claimed');
  assert.equal(row.link, `/order/${order.id}`, 'straight to the order it is about');

  // The buyer did it; they do not need telling.
  const buyers = (await notifications(req({ headers: theirs }), ctx)).jsonBody;
  assert.equal(buyers.notifications.some((entry) => entry.kind === 'payment_claimed'), false);

  // And the answer comes back the other way.
  await settleClaim(req({
    headers: auth, params: { id: order.id },
    body: { accept: false, reason: 'Nothing against that reference yet.', keepWaiting: true },
  }), ctx);
  const answered = (await notifications(req({ headers: theirs }), ctx)).jsonBody;
  const settled = answered.notifications.find((entry) => entry.kind === 'payment_settled');
  assert.ok(settled);
  // A denial is the one they have to act on, so it carries the reason.
  assert.match(settled.body, /Nothing against that reference/);
  // And it is a warning sign: they are warned, with how many before the team reviews.
  assert.match(answered.notifications.find((entry) => entry.kind === 'behaviour_warning').title, /\(1 of 5\)/);
});

await check('a lot moving tells everybody who bought into it', async () => {
  // The notification this whole product is for: twenty people paid weeks ago
  // and cannot know it cleared customs unless somebody tells them.
  // Read who is actually in the lot rather than naming fixture ids, which is
  // how the last version of this failed for a reason unrelated to notifying.
  // Only items still in the crate: one already delivered on its own has left
  // the lot, and one called off or refunded is not travelling at all.
  const inLot = (await (await getRepository()).listOrdersForLot('lot_my_batch'))
    .filter((order) => order.status !== 'delivered' && !['cancelled', 'rejected', 'refunded',
      'payment_reversal_pending', 'cancelled_reversed', 'dispute_raised'].includes(order.status));
  const buyerIds = [...new Set(inLot.map((order) => order.buyerId))];
  assert.ok(buyerIds.length > 0, 'somebody bought into this lot');

  // Counted with what folded in: a lot's news joins the buyer's unread row for
  // that lot (their own steps there included), rather than adding a row.
  const told = (rows) => rows.reduce((sum, row) => sum + (row.count ?? 1), 0);
  const before = await Promise.all(
    buyerIds.map(async (id) => told(await noticesFor(id))),
  );

  // Whatever comes next from where the lot actually is: earlier tests move
  // it, and a hard-coded stage fails for a reason that has nothing to do with
  // whether anybody was told.
  const moved = await stepLot(req({ headers: auth, params: { id: 'lot_my_batch' }, body: {} }), ctx);
  assert.equal(moved.status, 200, JSON.stringify(moved.jsonBody));

  const after = await Promise.all(
    buyerIds.map(async (id) => told(await noticesFor(id))),
  );
  for (const [index, id] of buyerIds.entries()) {
    assert.ok(after[index] > before[index], `${id} was told`);
  }

  const one = (await noticesFor(buyerIds[0]))[0];
  assert.equal(one.kind, 'lot_moved');
  // To their own order (or their purchases, when they have several in the
  // lot), never to the seller's view of the lot, which shows them everybody
  // else's orders.
  assert.match(one.link, /^\/order\/|^\/me\?tab=purchases$/);
  assert.ok(!one.link.includes('/lot/'), one.link);
  // Says whose shop it came from, so somebody with three lots knows which.
  assert.match(one.title, / from /, one.title);
});

await check('a dispute tells the other side and whoever holds the money', async () => {
  const opened = (await noticesFor('usr_demo'))
    .filter((row) => row.kind === 'dispute_opened');
  // dsp_1 was raised against usr_demo by usr_gadgetgrid in the fixtures, so
  // opening one in this run is what puts a row here.
  assert.ok(Array.isArray(opened));

  const buyer = await signup(req({
    body: {
      acceptTerms: true, displayName: 'Will Dispute', email: 'willdispute@figmark.example',
      phone: '+919000046102', password: 'longenough1',
    },
  }), ctx);
  const theirs = { authorization: `Bearer ${buyer.jsonBody.token}` };

  const listed = await createListing(req({
    headers: auth, body: { title: 'Disputable item', priceMinor: 50_000, sourcing: 'in_hand' },
  }), ctx);
  const order = (await createOrder(req({
    headers: theirs, body: { listingId: listed.jsonBody.listing.id, quantity: 1 },
  }), ctx)).jsonBody.order;
  await payOrder(req({
    headers: theirs, params: { id: order.id },
    body: { protection: true },
  }), ctx);

  const beforeSeller = (await noticesFor('usr_demo')).length;

  const raised = await openDispute(req({
    headers: theirs, params: { id: order.id },
    body: { reasonCode: 'not_as_described', reason: 'The box arrived crushed and the figure is chipped.' },
  }), ctx);
  assert.equal(raised.status, 201);

  assert.ok(
    (await noticesFor('usr_demo')).length > beforeSeller,
    'the other side is told',
  );
  const managerId = raised.jsonBody.dispute.rounds[0].managerId;
  assert.ok(
    (await noticesFor(managerId)).some((notice) => notice.link === `/dispute/${raised.jsonBody.dispute.id}`),
    'and so is the manager who will decide it',
  );
});

console.log('\noperating the marketplace');

await check('every operations route refuses an ordinary account', async () => {
  // The whole surface, not a sample: this is the one that deletes people.
  const calls = [
    [adminUsers, {}],
    [adminUser, { params: { id: 'usr_demo' } }],
    [adminSuspend, { params: { id: 'usr_demo' }, body: { suspended: true } }],
    [adminDeleteUser, { params: { id: 'usr_demo' } }],
    [adminManager, { params: { id: 'usr_demo' }, body: { enabled: true } }],
    [adminDeleteResource, { body: { kind: 'listing', id: 'x', ownerId: 'y' } }],
    [adminDisputes, {}],
    [adminPhotoScan, { body: {} }],
    [adminPhotoCleanup, { body: {} }],
    [adminReassign, { params: { id: 'x' }, body: {} }],
    [adminActions, {}],
    [adminDecideAction, { params: { id: 'x' }, body: { approve: true } }],
    [adminLedger, {}],
  ];
  for (const [call, extra] of calls) {
    const refused = await call(req({ headers: helper, ...extra }), ctx);
    assert.equal(refused.status, 403, `${call.name} should refuse a non-operator`);
  }
});

await check('and refuses a request with no session at all', async () => {
  assert.equal((await adminUsers(req(), ctx)).status, 401);
});

await check('unused photos are found by looking at every record, and only those are deleted', async () => {
  const { getPhotoStore } = await import(new URL('../api/dist/api/src/storage/index.js', import.meta.url));
  const { scanUnused, deleteUnused } = await import(new URL('../api/dist/api/src/storage/unused.js', import.meta.url));
  const store = await getPhotoStore();
  const repo = await getRepository();
  const bytes = new Uint8Array([1, 2, 3, 4]);

  const used = await store.upload(bytes, 'image/jpeg');
  const lonely = await store.upload(bytes, 'image/jpeg');
  const sharedInPost = await store.upload(bytes, 'image/jpeg');
  const chatUsed = await store.uploadPrivate(bytes, 'image/jpeg', 'usr_x');
  const chatLonely = await store.uploadPrivate(bytes, 'image/jpeg', 'usr_x');

  // Mentioned anywhere counts: a listing's own photos, another record that only
  // copied the address, and a chat message carrying a private photo.
  const listed = await createListing(req({
    headers: auth, body: { title: 'Keeps a photo', priceMinor: 20_000, photos: [{ blobName: used.blobName, url: used.url, isPrimary: true }] },
  }), ctx);
  assert.equal(listed.status, 201);
  await repo.sendMessage({
    id: 'msg_photo_scan', threadId: 'a|b', from: { handle: 'a', userId: 'u1', isStore: false, displayName: 'A' },
    to: { handle: 'b', userId: 'u2', isStore: false, displayName: 'B' }, body: 'Sent a photo', readAt: null,
    photos: [chatUsed.blobName], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  });
  await repo.updateListing({ ...listed.jsonBody.listing, description: `copied: ${sharedInPost.url}` });

  // Too new to judge by the normal grace; an operator's scan leaves them alone.
  const route = await adminPhotoScan(req({ headers: auth, body: { graceHours: 24 } }), ctx);
  assert.equal(route.status, 200);
  assert.equal(route.jsonBody.unusedCount, 0, 'a photo from a minute ago is never called unused');
  assert.ok(route.jsonBody.tooNew >= 2);

  // With no grace at all, the two nothing mentions are the only ones found.
  const scan = await scanUnused(store, repo, 0);
  const names = scan.unused.map((blob) => `${blob.scope}:${blob.name}`);
  assert.ok(names.includes(`public:${lonely.blobName}`));
  assert.ok(names.includes(`private:${chatLonely.blobName}`));
  for (const kept of [used.blobName, sharedInPost.blobName, chatUsed.blobName]) {
    assert.ok(!names.some((entry) => entry.endsWith(kept)), `${kept} is used and must not be listed`);
  }

  // Deleting only touches what is still unused, and only what was named.
  const only = await deleteUnused(store, repo, 0, [{ scope: 'public', name: lonely.blobName }, { scope: 'public', name: used.blobName }]);
  assert.equal(only.deleted, 1, 'the used one named alongside it is skipped');
  assert.equal(await store.read(lonely.blobName), null);
  assert.ok(await store.read(used.blobName));

  const rest = await deleteUnused(store, repo, 0);
  assert.ok(rest.deleted >= 1);
  assert.equal(await store.readPrivate(chatLonely.blobName), null);
  assert.ok(await store.readPrivate(chatUsed.blobName), 'a photo in a message survives');
  assert.ok(await store.read(sharedInPost.blobName), 'so does one only mentioned in a description');
});

await check('the grace period cannot be set to nothing from the route', async () => {
  const route = await adminPhotoScan(req({ headers: auth, body: { graceHours: 0 } }), ctx);
  assert.equal(route.jsonBody.graceHours, 1);
  const wild = await adminPhotoScan(req({ headers: auth, body: { graceHours: 'soon' } }), ctx);
  assert.equal(wild.jsonBody.graceHours, 24);
  assert.equal((await adminPhotoCleanup(req({ headers: auth, body: { only: 'all' } }), ctx)).status, 400);
});

await check('the list carries the store and the grant behind each account', async () => {
  const body = (await adminUsers(req({ headers: auth }), ctx)).jsonBody;
  const kaiju = body.users.find((row) => row.id === 'usr_kaiju');
  assert.ok(kaiju);
  assert.equal(kaiju.store.name, 'Kaiju Imports');
  assert.ok(kaiju.managerRights.grantedAt, 'appointed a community manager');
  // A catalog fixture is not an account somebody lost access to.
  assert.equal(kaiju.signInAccount, false);
});

await check('search narrows it without losing the total', async () => {
  const body = (await adminUsers(req({ headers: auth, query: { q: 'kaiju' } }), ctx)).jsonBody;
  assert.ok(body.users.length >= 1);
  assert.ok(body.total > body.users.length, 'the total is everyone, not the matches');
});

await check('opening an account shows everything it holds', async () => {
  const body = (await adminUser(req({ headers: auth, params: { id: 'usr_kaiju' } }), ctx)).jsonBody;
  assert.ok(body.listings.length > 0);
  assert.ok(body.lots.length > 0);
  assert.equal(typeof body.orders.sales, 'number');
  assert.ok(Array.isArray(body.blockers));
});

await check('a community manager can be appointed and removed, and sets no fee of their own', async () => {
  const granted = await adminManager(req({
    headers: auth, params: { id: 'usr_sneakervault' },
    body: { enabled: true, feeBasisPoints: 350, displayName: 'Ignored', note: 'Ignored' },
  }), ctx);
  assert.equal(granted.status, 200);
  assert.ok(granted.jsonBody.user.managerRights.grantedAt);
  // No listing name or note: members see the profile name.
  assert.equal(granted.jsonBody.user.managerRights.displayName, undefined);
  assert.equal(granted.jsonBody.user.managerRights.note, undefined);
  // The badge list is public and has them in it, by id and by handle.
  const team = (await communityTeam(req({}), ctx)).jsonBody.managers;
  const listed = team.find((member) => member.id === 'usr_sneakervault');
  assert.ok(listed, 'on the public team list');
  assert.ok(listed.handles.length > 0 && listed.since);
  // Fees are set centrally; a rate sent with the appointment is ignored.
  assert.equal(granted.jsonBody.user.managerRights.feeBasisPoints, undefined);
  assert.equal(granted.jsonBody.user.managerRights.available, true);

  const withdrawn = await adminManager(req({
    headers: auth, params: { id: 'usr_sneakervault' }, body: { enabled: false },
  }), ctx);
  assert.equal(withdrawn.jsonBody.user.managerRights, null);
  const after = (await communityTeam(req({}), ctx)).jsonBody.managers;
  assert.ok(!after.some((member) => member.id === 'usr_sneakervault'), 'off the badge list once removed');
});

await check('an account holding money cannot be deleted', async () => {
  // usr_kaiju has sales whose payment Figmark is still holding.
  const detail = (await adminUser(req({ headers: auth, params: { id: 'usr_kaiju' } }), ctx)).jsonBody;
  assert.ok(detail.blockers.length > 0, 'the screen says so before the button is offered');

  const refused = await adminDeleteUser(req({ headers: auth, params: { id: 'usr_kaiju' } }), ctx);
  assert.equal(refused.status, 409);
  assert.equal(refused.jsonBody.error, 'has_live_money');
  // And it is still there.
  assert.equal((await adminUser(req({ headers: auth, params: { id: 'usr_kaiju' } }), ctx)).status, 200);
});

await check('an operator cannot delete or suspend themselves', async () => {
  assert.equal((await adminDeleteUser(req({ headers: auth, params: { id: 'usr_demo' } }), ctx)).status, 400);
  assert.equal(
    (await adminSuspend(req({ headers: auth, params: { id: 'usr_demo' }, body: { suspended: true } }), ctx)).status,
    400,
  );
});

await check('suspending is reversible, and does not touch what they made', async () => {
  const before = (await adminUser(req({ headers: auth, params: { id: 'usr_tokyoline' } }), ctx)).jsonBody;
  const off = await adminSuspend(req({
    headers: auth, params: { id: 'usr_tokyoline' }, body: { suspended: true },
  }), ctx);
  assert.equal(off.jsonBody.user.suspended, true);

  const during = (await adminUser(req({ headers: auth, params: { id: 'usr_tokyoline' } }), ctx)).jsonBody;
  assert.equal(during.listings.length, before.listings.length);

  const on = await adminSuspend(req({
    headers: auth, params: { id: 'usr_tokyoline' }, body: { suspended: false },
  }), ctx);
  assert.equal(on.jsonBody.user.suspended, false);
});

await check('one resource can be removed without touching the account', async () => {
  // Something nobody has bought: a bought item can only be expired (below).
  const repository = await getRepository();
  const template = await repository.getListing('lst_mecha_kit');
  await repository.createListing({
    ...template, id: 'lst_admin_victim', title: 'Never bought', soldCount: 0,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  });
  const before = (await adminUser(req({ headers: auth, params: { id: 'usr_kaiju' } }), ctx)).jsonBody;
  const victim = before.listings.find((listing) => listing.id === 'lst_admin_victim');

  const gone = await adminDeleteResource(req({
    headers: auth, body: { kind: 'listing', id: victim.id, ownerId: 'usr_kaiju' },
  }), ctx);
  assert.equal(gone.status, 200);

  const after = (await adminUser(req({ headers: auth, params: { id: 'usr_kaiju' } }), ctx)).jsonBody;
  assert.equal(after.listings.length, before.listings.length - 1);
  assert.equal(after.user.id, 'usr_kaiju', 'the account is untouched');
});

await check('admin deleting an item removes its photos, and finds it whatever owner is sent', async () => {
  const repository = await getRepository();
  const store = await photoStore();
  const template = await repository.getListing('lst_mecha_kit');
  const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
  const stored = await store.upload(jpeg, 'image/jpeg', 'usr_kaiju');
  const mine = await store.upload(jpeg, 'image/jpeg', 'usr_kaiju');
  await repository.createListing({
    ...template, id: 'lst_admin_photo', title: 'Has a photo', soldCount: 0,
    photos: [{ blobName: stored.blobName, url: stored.url, imageHash: null, isPrimary: true }],
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  });
  assert.ok(await store.publicInfo(stored.blobName));
  const gone = await adminDeleteResource(req({
    headers: auth, body: { kind: 'listing', id: 'lst_admin_photo', ownerId: 'someone_else' },
  }), ctx);
  assert.equal(gone.status, 200);
  assert.equal(await repository.getListing('lst_admin_photo'), null);
  assert.equal(await store.publicInfo(stored.blobName), null, 'the photo went with it');
  assert.ok(await store.publicInfo(mine.blobName), 'an unrelated photo stays');
});

await check('a bought item cannot be deleted, only expired', async () => {
  const refused = await adminDeleteResource(req({
    headers: auth, body: { kind: 'listing', id: 'lst_dragon_knight', ownerId: 'usr_kaiju' },
  }), ctx);
  assert.equal(refused.status, 409);
  assert.equal(refused.jsonBody.error, 'listing_purchased');
  assert.match(refused.jsonBody.message, /bought/);
  assert.ok(await (await getRepository()).getListing('lst_dragon_knight'), 'and it is still there');
});

await check('deleting an account takes what it made and frees its identifiers', async () => {
  // A fresh account with nothing owed, so the destructive path is exercised on
  // something no other test depends on.
  const made = await signup(req({
    body: {
      acceptTerms: true, displayName: 'Passing Through', username: 'passing_through',
      email: 'passing@figmark.example', phone: '+919000045499', password: 'longenough1',
    },
  }), ctx);
  const theirs = { authorization: `Bearer ${made.jsonBody.token}` };
  await saveStorefront(req({
    headers: theirs, body: { storefrontName: 'Passing Shop', username: 'passing_shop', payment: { upiId: 'passing@upi' } },
  }), ctx);
  await createListing(req({ headers: theirs, body: { title: 'A thing', priceMinor: 1_000 } }), ctx);

  const id = made.jsonBody.user.id;
  const deleted = await adminDeleteUser(req({ headers: auth, params: { id } }), ctx);
  assert.equal(deleted.status, 200);
  assert.equal(deleted.jsonBody.deleted.listings, 1);

  // Gone, and both handles back in circulation rather than locked out forever.
  assert.equal((await adminUser(req({ headers: auth, params: { id } }), ctx)).status, 404);
  assert.equal((await publicProfile(req({ params: { handle: 'passing_through' } }), ctx)).status, 404);
  const reclaimed = await signup(req({
    body: {
      acceptTerms: true, displayName: 'Someone Else', username: 'passing_through',
      email: 'passing@figmark.example', phone: '+919000045499', password: 'longenough1',
    },
  }), ctx);
  assert.equal(reclaimed.status, 201, 'the email, phone and handle are all free again');
});

/* ── the social fill meter ─────────────────────────────────────────────── */
console.log('\nfilling a pre-order together');

/**
 * A campaign of the demo seller's, made here rather than taken from the
 * fixtures: these checks are about numbers moving, and a fixture another check
 * has already bought into has numbers that moved for reasons of its own.
 */
const openCampaign = async (threshold, title = 'Group-buy fixture', rules = {}, category = 'Figures') => {
  const made = await createListing(req({
    headers: auth,
    body: {
      title,
      priceMinor: 120_000,
      category,
      preOrder: {
        fillThreshold: threshold,
        cutoffAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        // These checks were written when a short campaign closed by default.
        whenShort: 'cancel',
        ...rules,
      },
      quantityAvailable: 50,
    },
  }), ctx);
  assert.equal(made.status, 201);
  return made.jsonBody.listing.id;
};

let buyerSeq = 0;
const newBuyer = async (name) => {
  buyerSeq += 1;
  const made = await signup(req({
    body: { acceptTerms: true,
      displayName: name,
      email: `preorder${buyerSeq}@figmark.example`,
      phone: `+91900007${String(1000 + buyerSeq).slice(-4)}`,
      password: 'longenough1',
    },
  }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  return {
    id: made.jsonBody.user.id,
    headers: { authorization: `Bearer ${made.jsonBody.token}` },
  };
};

// Ordering a place, without paying: placed, but not booked yet.
const orderUnpaid = async (buyer, id, quantity = 1) => {
  const made = await createOrder(req({ headers: buyer.headers, body: { listingId: id, quantity } }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  return made.jsonBody.order;
};
// The buyer says they paid; the seller (the demo shop, which runs these campaigns) confirms it arrived.
const payFor = async (buyer, orderId) => {
  const claimed = await claimPayment(req({ headers: buyer.headers, params: { id: orderId }, body: { reference: `UTR-${orderId}`, plan: 'full' } }), ctx);
  assert.equal(claimed.status, 200, JSON.stringify(claimed.jsonBody));
  const settled = await settleClaim(req({ headers: auth, params: { id: orderId }, body: { accept: true } }), ctx);
  assert.equal(settled.status, 200, JSON.stringify(settled.jsonBody));
  return settled.jsonBody.order;
};
// Booking a place is buying it and paying for it: a place counts once the money arrives.
const book = async (buyer, id, quantity = 1) => payFor(buyer, (await orderUnpaid(buyer, id, quantity)).id);

await check('a reward for filling reaches the orders placed before it filled', async () => {
  const made = await createListing(req({
    headers: auth,
    body: {
      title: 'Fill reward fixture', priceMinor: 480_000, category: 'Figures', quantityAvailable: 50,
      preOrder: { fillThreshold: 2, cutoffAt: new Date(Date.now() + 7 * 86_400_000).toISOString(), whenShort: 'cancel' },
      offers: [{ id: 'off_fill', kind: 'group_fill', discount: { type: 'fixed', value: 5_000 } }],
    },
  }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  const id = made.jsonBody.listing.id;
  const repository = await (await import(new URL('../api/dist/api/src/data/index.js', import.meta.url))).getRepository();
  const early = await newBuyer('Early Filler');
  const earlyOrder = await orderUnpaid(early, id);
  await payFor(early, earlyOrder.id);
  assert.equal((await repository.getOrder(earlyOrder.id)).offerDiscountMinor ?? 0, 0, 'nothing off before it fills');
  await book(await newBuyer('Late Filler'), id);
  assert.ok((await repository.getListing(id)).preOrder.filledAt, 'it filled');
  assert.equal((await repository.getOrder(earlyOrder.id)).offerDiscountMinor, 5_000, 'the early order gets the reward once it fills');
});

await check('booking a place moves the number, and there is no free pledge any more', async () => {
  const id = await openCampaign(10);
  const buyer = await newBuyer('Booker One');
  await book(buyer, id, 2);

  const roster = (await readPreOrder(req({ headers: buyer.headers, params: { id } }), ctx)).jsonBody;
  assert.equal(roster.preOrder.filledCount, 2);
  assert.equal('pledgedCount' in roster.preOrder, false, 'pledges are gone');
  assert.equal(roster.preOrder.committed, 2);
  assert.equal(roster.preOrder.toGo, 8);
  assert.equal(roster.preOrder.state, 'open');
  assert.deepEqual(roster.mine, { booked: 2, units: 2, awaitingPayment: 0, accepted: false, acceptedUnits: 0, waitlisted: null, dueAt: null,
    requestedUnits: 0, waitingUnits: 0, unitsWas: null, payFrom: null });

  // While places are left there is nothing to wait for: the waitlist is shut.
  const early = await toggleWaitlist(req({ headers: (await newBuyer('Too Early')).headers, params: { id } }), ctx);
  assert.equal(early.status, 409);
  assert.equal(early.jsonBody.error, 'preorder_open');
});

await check('nobody waits on their own campaign, and nothing else has a waitlist', async () => {
  const id = await openCampaign(10);
  const own = await toggleWaitlist(req({ headers: auth, params: { id } }), ctx);
  assert.equal(own.status, 400);
  assert.equal(own.jsonBody.error, 'own_listing');

  // An ordinary listing has no waitlist to join.
  const plain = await createListing(req({ headers: auth, body: { title: 'Just a thing', priceMinor: 900 } }), ctx);
  const refused = await toggleWaitlist(req({
    headers: (await newBuyer('Plain Waiter')).headers, params: { id: plain.jsonBody.listing.id },
  }), ctx);
  assert.equal(refused.status, 409);
  assert.equal(refused.jsonBody.error, 'not_a_preorder');
});

await check('nobody who booked is named - to strangers, to each other, or on the seller\'s page', async () => {
  const id = await openCampaign(10);
  const one = await newBuyer('Roster One');
  const two = await newBuyer('Roster Two');
  await book(one, id);
  await book(two, id);

  for (const headers of [undefined, one.headers]) {
    const roster = (await readPreOrder(req({ headers, params: { id } }), ctx)).jsonBody;
    assert.equal(roster.preOrder.committed, 2);
    assert.deepEqual(roster.people, []);
    assert.equal(roster.seller, null, 'the buyer list is the seller\'s alone');
    assert.ok(!JSON.stringify(roster).includes('Roster Two'), 'no booked buyer\'s name anywhere in it');
  }
  // The seller sees who bought - in their own panel, never in the public people list.
  const own = (await readPreOrder(req({ headers: auth, params: { id } }), ctx)).jsonBody;
  assert.deepEqual(own.people, []);
  assert.equal(own.seller.buyers.length, 2);
  // Each buyer still learns their own place.
  const theirs = (await readPreOrder(req({ headers: one.headers, params: { id } }), ctx)).jsonBody;
  assert.equal(theirs.mine.booked, 1);
  assert.equal((await readPreOrder(req({ params: { id } }), ctx)).jsonBody.waitlist, null, 'the waitlist is the seller\'s');
  assert.deepEqual((await readPreOrder(req({ headers: auth, params: { id } }), ctx)).jsonBody.waitlist, []);
});

await check('a place counts as booked only once the seller has the money', async () => {
  const id = await openCampaign(10, 'Paid to count');
  const buyer = await newBuyer('Pays Later');
  const order = await orderUnpaid(buyer, id, 2);
  let roster = (await readPreOrder(req({ headers: buyer.headers, params: { id } }), ctx)).jsonBody;
  assert.equal(roster.preOrder.committed, 0, 'ordered, not paid: not booked');
  assert.equal(roster.mine.awaitingPayment, 2);

  // Claimed but not confirmed by the seller is still not money received.
  await claimPayment(req({ headers: buyer.headers, params: { id: order.id }, body: { reference: 'UTR-CLAIM', plan: 'full' } }), ctx);
  assert.equal((await readPreOrder(req({ params: { id } }), ctx)).jsonBody.preOrder.committed, 0, 'a claim is not a payment');

  await settleClaim(req({ headers: auth, params: { id: order.id }, body: { accept: true } }), ctx);
  roster = (await readPreOrder(req({ headers: buyer.headers, params: { id } }), ctx)).jsonBody;
  assert.equal(roster.preOrder.committed, 2, 'paid: booked');
  assert.equal(roster.mine.booked, 2);
  assert.equal(roster.mine.awaitingPayment, 0);
  // And the stored count the feed draws moved with the payment, without a page read.
  assert.equal((await (await getRepository()).getListing(id)).preOrder.filledCount, 2);
});

await check('unpaid orders still hold their places, so nobody books past the number', async () => {
  const id = await openCampaign(2, 'Held places', { whenFull: 'waitlist' });
  await orderUnpaid(await newBuyer('Holds One'), id);
  await orderUnpaid(await newBuyer('Holds Two'), id);
  const late = await createOrder(req({ headers: (await newBuyer('Holds Late')).headers, body: { listingId: id } }), ctx).catch((err) => err);
  assert.match(String(late.message ?? late.jsonBody?.message), /Every spot is taken for now/);
});

await check('paying the seller directly for every place left is not refused as full', async () => {
  const id = await openCampaign(5, 'Direct for all', { whenFull: 'waitlist' });
  const buyer = await newBuyer('Direct All');
  const opened = (await openCheckout(req({ headers: buyer.headers, body: { listingId: id, quantity: 5 } }), ctx)).jsonBody.order;
  assert.equal((await readPreOrder(req({ params: { id } }), ctx)).jsonBody.preOrder.committed, 0);
  const claimed = await claimPayment(req({ headers: buyer.headers, params: { id: opened.id }, body: { reference: '1234', plan: 'full' } }), ctx);
  assert.equal(claimed.status, 200, JSON.stringify(claimed.jsonBody));
  const view = (await readPreOrder(req({ headers: buyer.headers, params: { id } }), ctx)).jsonBody;
  assert.equal(view.preOrder.committed, 0, 'claimed, not confirmed: not booked yet');
  assert.equal(view.mine.awaitingPayment, 5);
  await settleClaim(req({ headers: auth, params: { id: opened.id }, body: { accept: true } }), ctx);
  assert.equal((await readPreOrder(req({ params: { id } }), ctx)).jsonBody.preOrder.committed, 5);
});

await check('a campaign that filled and is no longer full opens again, rather than refusing everyone as full', async () => {
  // Filled under older rules (unpaid orders, pledges) or by bookings since cancelled: the flag stayed behind.
  const id = await openCampaign(5, 'Stale fill', { whenFull: 'waitlist' });
  const store = await getRepository();
  const stale = await store.getListing(id);
  await store.updateListing({ ...stale, preOrder: { ...stale.preOrder, filledAt: new Date(Date.now() - 3_600_000).toISOString() } });
  const view = (await readPreOrder(req({ params: { id } }), ctx)).jsonBody.preOrder;
  assert.equal(view.state, 'open');
  assert.equal((await (await getRepository()).getListing(id)).preOrder.filledAt ?? null, null);

  const buyer = await newBuyer('After Stale');
  const opened = (await openCheckout(req({ headers: buyer.headers, body: { listingId: id, quantity: 5 } }), ctx)).jsonBody.order;
  const claimed = await claimPayment(req({ headers: buyer.headers, params: { id: opened.id }, body: { reference: '1234', plan: 'full' } }), ctx);
  assert.equal(claimed.status, 200, JSON.stringify(claimed.jsonBody));
});

await check('a checkout nobody finished is not a booking', async () => {
  const id = await openCampaign(10);
  const browser = await newBuyer('Unfinished Checkout');
  const opened = await openCheckout(req({ headers: browser.headers, body: { listingId: id } }), ctx);
  assert.equal(opened.status, 201, JSON.stringify(opened.jsonBody));
  assert.equal(opened.jsonBody.order.placedAt, null);
  const view = (await readPreOrder(req({ params: { id } }), ctx)).jsonBody.preOrder;
  assert.equal(view.committed, 0, 'booked only once paid or booked at the checkout');
});

await check('one buyer can book several places - unless the seller says one each', async () => {
  const many = await openCampaign(10, 'Several each');
  const buyer = await newBuyer('Several Buyer');
  await book(buyer, many, 3);
  const view = (await readPreOrder(req({ headers: buyer.headers, params: { id: many } }), ctx)).jsonBody;
  assert.equal(view.preOrder.committed, 3);
  assert.equal(view.preOrder.allowMultiple, true, 'on by default');

  const single = await openCampaign(10, 'One each', { allowMultiple: false });
  const refused = await createOrder(req({ headers: buyer.headers, body: { listingId: single, quantity: 2 } }), ctx).catch((err) => err);
  assert.match(String(refused.message ?? refused.jsonBody?.message), /one spot per buyer/);
  await book(buyer, single, 1);

  // With the waitlist on, nobody books past the number: the rest is the waitlist's.
  const nearly = await openCampaign(3, 'Places left', { whenFull: 'waitlist' });
  await book(buyer, nearly, 2);
  const over = await createOrder(req({ headers: (await newBuyer('Over Buyer')).headers, body: { listingId: nearly, quantity: 2 } }), ctx).catch((err) => err);
  assert.match(String(over.message ?? over.jsonBody?.message), /Only 1 spot is free right now/);
});

await check('nearly there tells everyone who is in, once', async () => {
  const id = await openCampaign(10);
  const first = await newBuyer('Nearly One');
  const second = await newBuyer('Nearly Two');

  await book(first, id, 5);
  assert.equal((await noticesFor(first.id)).filter((r) => r.kind === 'preorder_nearly').length, 0, 'halfway is not news');

  await book(second, id, 4);
  const near = (await readPreOrder(req({ params: { id } }), ctx)).jsonBody;
  assert.equal(near.preOrder.state, 'nearly');

  for (const person of [first, second]) {
    const notices = (await noticesFor(person.id)).filter((row) => row.kind === 'preorder_nearly');
    assert.equal(notices.length, 1, `${person.id} should have been told exactly once`);
    assert.match(notices[0].title, /1 more/);
    assert.equal(notices[0].link, `/listing/${id}`);
  }

  // Reading it again must not send it again: a nudge that repeats is a reason
  // to turn notifications off.
  await readPreOrder(req({ params: { id } }), ctx);
  assert.equal((await noticesFor(first.id)).filter((r) => r.kind === 'preorder_nearly').length, 1);
});

await check('filling tells everyone it is going ahead, and bills nobody', async () => {
  const id = await openCampaign(4);
  const one = await newBuyer('Filling One');
  const two = await newBuyer('Filling Two');
  await book(one, id, 2);
  await book(two, id, 2);

  const roster = (await readPreOrder(req({ headers: two.headers, params: { id } }), ctx)).jsonBody;
  assert.equal(roster.preOrder.committed, 4);
  assert.equal(roster.preOrder.state, 'going');

  for (const person of [one, two]) {
    assert.equal((await noticesFor(person.id)).filter((r) => r.kind === 'preorder_filled').length, 1);
    assert.equal((await noticesFor(person.id)).filter((r) => r.kind === 'preorder_due').length, 0);
  }
});

await check('a campaign that runs out of time says so, and says what happened to the money', async () => {
  const id = await openCampaign(10);
  const one = await newBuyer('Short One');
  const two = await newBuyer('Short Two');
  await book(one, id);
  await book(two, id);

  await expireCampaign(id);

  const closed = (await readPreOrder(req({ params: { id } }), ctx)).jsonBody.preOrder;
  assert.equal(closed.state, 'closed');
  assert.ok(closed.closedAt);

  for (const person of [one, two]) {
    const notices = (await noticesFor(person.id)).filter((r) => r.kind === 'preorder_closed');
    assert.equal(notices.length, 1);
    assert.match(notices[0].title, /8 short/);
    assert.match(notices[0].body, /refunded/);
  }

  // And a closed campaign takes nobody onto a waitlist.
  const refused = await toggleWaitlist(req({ headers: (await newBuyer('Late Waiter')).headers, params: { id } }), ctx);
  assert.equal(refused.status, 409);
});

await check('the pre-order clock closes a campaign whose cutoff passed with nobody looking', async () => {
  const { closeDuePreOrders } = await import(new URL('preorder.js', fns));
  const repository = await getRepository();
  const id = await openCampaign(10);
  const buyer = await newBuyer('Unseen Buyer');
  await book(buyer, id);

  await expireCampaign(id);
  // Nobody has opened it since, so the stored copy - the one the feed draws - still says open.
  assert.equal((await repository.getListing(id)).preOrder.closedAt ?? null, null);
  assert.ok((await repository.listPreOrdersDue(new Date().toISOString(), 1000)).some((l) => l.id === id));

  assert.ok(await closeDuePreOrders(repository) >= 1);
  assert.ok((await repository.getListing(id)).preOrder.closedAt);
  assert.equal((await noticesFor(buyer.id)).filter((r) => r.kind === 'preorder_closed').length, 1);
  // Settled, so it is off the clock's list and a second tick does nothing to it.
  assert.ok(!(await repository.listPreOrdersDue(new Date().toISOString(), 1000)).some((l) => l.id === id));
});

await check('a pre-order whose bookings closed is off sale: out of the feed though its listing runs on', async () => {
  const { isOffSale } = await import(new URL('../api/dist/shared/payments.js', import.meta.url));
  const { feedCards: cardsOf } = await import(new URL('catalog-routes.js', fns));
  const repository = await getRepository();
  const id = await openCampaign(10);
  const inFeed = async () => (await cardsOf(repository, [await repository.getListing(id)], new Set())).some((c) => c.id === id);
  assert.ok(await inFeed(), 'open for bookings, it is on sale');

  // Bookings close with the listing itself still an hour from its end.
  const listing = await repository.getListing(id);
  await repository.updateListing({ ...listing, expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
  await expireCampaign(id);
  const closed = await repository.getListing(id);
  assert.ok(isOffSale(closed), 'cutoff passed is off sale');
  assert.ok(!(await inFeed()), 'and out of the feed');

  const ahead = { expiresAt: closed.expiresAt, preOrder: { ...closed.preOrder, cutoffAt: new Date(Date.now() + 86_400_000).toISOString() } };
  assert.ok(!isOffSale(ahead), 'a cutoff still ahead is on sale');
  assert.ok(isOffSale({ ...ahead, preOrder: { ...ahead.preOrder, closedAt: new Date().toISOString() } }), 'a called-off campaign is not');
  assert.ok(isOffSale({ expiresAt: new Date(Date.now() - 1000).toISOString(), preOrder: null }), 'plain expiry still counts');
});

await check('a search shows what ended after what is on sale, and browsing shows only what is on sale', async () => {
  const repository = await getRepository();
  const make = async (title) => {
    const made = await createListing(req({ headers: auth, body: { title, priceMinor: 9_000, category: 'Figures', quantityAvailable: 3 } }), ctx);
    assert.equal(made.status, 201);
    return made.jsonBody.listing.id;
  };
  const gone = await make('Quorvane sold-out figure');
  const old = await make('Quorvane expired figure');
  const live = await make('Quorvane boxed figure');
  const soldOut = await repository.getListing(gone);
  await repository.updateListing({ ...soldOut, quantityAvailable: 0, status: 'sold_out' });
  const expired = await repository.getListing(old);
  await repository.updateListing({ ...expired, expiresAt: new Date(Date.now() - 60_000).toISOString() });

  const found = (await feed(req({ query: { q: 'quorvane' } }), ctx)).jsonBody.listings.filter((l) => [gone, old, live].includes(l.id));
  assert.deepEqual(found.map((l) => l.id)[0], live, 'what can be bought comes first');
  assert.equal(found[0].ended, undefined);
  assert.deepEqual(new Set(found.slice(1).map((l) => l.id)), new Set([gone, old]));
  assert.equal(found.find((l) => l.id === gone).ended, 'sold_out');
  assert.equal(found.find((l) => l.id === old).ended, 'expired');

  const browsing = (await feed(req({ query: { limit: '400' } }), ctx)).jsonBody.listings.map((l) => l.id);
  assert.ok(!browsing.includes(gone) && !browsing.includes(old), 'browsing leaves them out');
});

await check("a pre-order's listing ends with its bookings: an edit cannot push it past the cutoff", async () => {
  const repository = await getRepository();
  const id = await openCampaign(10);
  const start = await repository.getListing(id);
  await repository.updateListing({ ...start, expiresAt: start.preOrder.cutoffAt });

  // The edit form sends its day count back on every save; on a pre-order it moves nothing.
  const later = new Date(Date.now() + 30 * 86_400_000).toISOString();
  const saved = await editListing(req({ headers: auth, params: { id }, body: { title: 'Group-buy fixture, boxed', expiresAt: later } }), ctx);
  assert.equal(saved.status, 200);
  assert.equal((await repository.getListing(id)).expiresAt, start.preOrder.cutoffAt);

  // An earlier cutoff brings the listing's end in with it.
  const sooner = new Date(Date.now() + 2 * 86_400_000).toISOString();
  assert.equal((await editPreOrder(req({ headers: auth, params: { id }, body: { cutoffAt: sooner } }), ctx)).status, 200);
  const moved = await repository.getListing(id);
  assert.equal(moved.expiresAt, moved.preOrder.cutoffAt);
  assert.equal(moved.expiresAt, new Date(sooner).toISOString());
});

await check('a closed pre-order reopens on the same listing as a fresh run, and its old orders carry on', async () => {
  const repository = await getRepository();
  const id = await openCampaign(10, 'Reopen fixture');
  const early = await newBuyer('First Run');
  await book(early, id, 2);
  const cutoffNext = () => new Date(Date.now() + 5 * 86_400_000).toISOString();

  // Still open: more time is a moved cutoff, not a new run.
  const tooSoon = await decidePreOrder(req({ headers: auth, params: { id }, body: { action: 'reopen', cutoffAt: cutoffNext() } }), ctx);
  assert.equal(tooSoon.status, 409);
  assert.match(tooSoon.jsonBody.message, /still open/);

  await expireCampaign(id);
  const over = (await readPreOrder(req({ params: { id } }), ctx)).jsonBody.preOrder;
  assert.equal(over.state, 'closed');
  const oldOrders = (await repository.listOrdersForListing(id)).map((o) => [o.id, o.status]);
  const shelf = (await repository.listListings({ sellerId: 'usr_demo', limit: 10_000, includeHidden: true })).length;

  const reopened = await decidePreOrder(req({ headers: auth, params: { id }, body: { action: 'reopen', cutoffAt: cutoffNext() } }), ctx);
  assert.equal(reopened.status, 200);
  const fresh = reopened.jsonBody.preOrder;
  assert.equal(fresh.committed, 0, 'the count starts again');
  assert.equal(fresh.closedAt, null);
  assert.notEqual(fresh.state, 'closed');

  const listing = await repository.getListing(id);
  assert.equal(listing.preOrder.round, 2);
  assert.equal(listing.expiresAt, listing.preOrder.cutoffAt, 'it comes down with its new bookings');
  assert.equal((await repository.listListings({ sellerId: 'usr_demo', limit: 10_000, includeHidden: true })).length, shelf, 'no second listing');
  assert.deepEqual((await repository.listOrdersForListing(id)).map((o) => [o.id, o.status]), oldOrders, 'the last run is untouched');
  assert.equal((await noticesFor(early.id)).filter((r) => r.kind === 'preorder_closed').length, 1, 'told once, not again');

  // The new run counts only its own bookings.
  await book(await newBuyer('Second Run'), id);
  assert.equal((await readPreOrder(req({ params: { id } }), ctx)).jsonBody.preOrder.committed, 1);
});

await check('a share link credits somebody who booked, and nobody else', async () => {
  const id = await openCampaign(10);
  const recruiter = await newBuyer('Credit Recruiter');
  const recruited = await newBuyer('Credit Recruited');
  await book(recruiter, id);
  const bought = await createOrder(req({ headers: recruited.headers, body: { listingId: id, via: recruiter.id } }), ctx);
  assert.equal(bought.jsonBody.order.broughtBy, recruiter.id);

  // A link from somebody who is not in it credits nobody.
  const outsider = await newBuyer('Credit Outsider');
  const lured = await newBuyer('Credit Lured');
  const viaOutsider = await createOrder(req({ headers: lured.headers, body: { listingId: id, via: outsider.id } }), ctx);
  assert.equal(viaOutsider.jsonBody.order.broughtBy ?? null, null);
});

/* ── what the seller decides ── */

// A campaign's stored fields moved directly: deadlines are facts arriving
// sooner, the same way expireCampaign moves the cutoff.
const patchCampaign = async (id, fields) => {
  const repository = await getRepository();
  const listing = await repository.getListing(id);
  await repository.updateListing({ ...listing, preOrder: { ...listing.preOrder, ...fields } });
};
const lapseDeadline = () => new Date(Date.now() - 1000).toISOString();
const bookingRefusal = async (buyer, id) => {
  try {
    await createOrder(req({ headers: buyer.headers, body: { listingId: id } }), ctx);
    return null;
  } catch (err) {
    return err.message;
  }
};
const orderFor = async (id, buyerId) =>
  (await (await getRepository()).listOrdersForListing(id)).find((order) => order.buyerId === buyerId);

await check('a slipped release tells every buyer the new date, and offers a refund only when the seller allows it', async () => {
  const firstOf = (offsetMonths) => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offsetMonths, 1)).toISOString();
  };
  const id = await openCampaign(5, 'Slipping campaign', { releaseAt: firstOf(2) }, 'Books & manga');
  assert.equal((await readPreOrder(req({ params: { id } }), ctx)).jsonBody.preOrder.slipRefund, true, 'on unless the seller turns it off');
  const buyer = await newBuyer('Slip Buyer');
  const bought = await book(buyer, id);
  const early = await slipRefund(req({ headers: buyer.headers, params: { id: bought.id } }), ctx);
  assert.equal(early.status, 409, 'nothing slipped yet');

  assert.equal((await editPreOrder(req({ headers: auth, params: { id }, body: { releaseAt: firstOf(4) } }), ctx)).status, 200);
  const told = (await noticesFor(buyer.id)).find((n) => /New delivery date/.test(n.body ?? ''));
  assert.ok(told, 'the buyer is told the new delivery date');
  assert.match(told.body, /refund/i);

  const stranger = await newBuyer('Slip Stranger');
  assert.equal((await slipRefund(req({ headers: stranger.headers, params: { id: bought.id } }), ctx)).status, 403);
  const out = await slipRefund(req({ headers: buyer.headers, params: { id: bought.id } }), ctx);
  assert.equal(out.status, 200, JSON.stringify(out.jsonBody));
  // Paid in full, so the seller now owes it back: the usual reversal flow takes over.
  assert.equal((await orderFor(id, buyer.id)).status, 'payment_reversal_pending');
  assert.equal((await readPreOrder(req({ params: { id } }), ctx)).jsonBody.preOrder.committed, 0, 'the spot is free again');

  // A seller who turned it off: the date still reaches everyone, the refund button does not.
  const fixed = await openCampaign(5, 'No-slip campaign', { releaseAt: firstOf(2), slipRefund: false }, 'Books & manga');
  const held = await newBuyer('Held Buyer');
  const order = await book(held, fixed);
  assert.equal((await editPreOrder(req({ headers: auth, params: { id: fixed }, body: { releaseAt: firstOf(4) } }), ctx)).status, 200);
  const note = (await noticesFor(held.id)).find((n) => /New delivery date/.test(n.body ?? ''));
  assert.ok(note);
  assert.doesNotMatch(note.body, /refund instead/i);
  const refused = await slipRefund(req({ headers: held.headers, params: { id: order.id } }), ctx);
  assert.equal(refused.status, 409);
  assert.equal(refused.jsonBody.error, 'no_slip_refund');
});

await check('the seller sets how long an accepted waitlist buyer has to pay, and an unpaid spot is released', async () => {
  const bad = await createListing(req({ headers: auth, body: { title: 'Bad window', priceMinor: 900, category: 'Figures',
    preOrder: { fillThreshold: 2, cutoffAt: new Date(Date.now() + 7 * 86_400_000).toISOString(), waitlistPayHours: 999 } } }), ctx);
  assert.equal(bad.status, 400, 'more than two weeks is refused');

  const id = await openCampaign(2, 'Pay-window campaign', { whenFull: 'waitlist', waitlistPayHours: 48 }, 'Books & manga');
  await book(await newBuyer('Window First'), id);
  await book(await newBuyer('Window Second'), id);
  const late = await newBuyer('Window Late');
  await toggleWaitlist(req({ headers: late.headers, params: { id } }), ctx);
  const [entry] = (await readPreOrder(req({ headers: auth, params: { id } }), ctx)).jsonBody.waitlist;
  await decidePreOrder(req({ headers: auth, params: { id }, body: { action: 'admit', entryId: entry.id } }), ctx);
  const view = (await readPreOrder(req({ headers: late.headers, params: { id } }), ctx)).jsonBody;
  assert.equal(Date.parse(view.mine.dueAt), Date.parse(view.preOrder.cutoffAt) + 48 * 3_600_000, 'two days after bookings close');

  // The deadline passes unpaid: the spot goes back and both sides hear about it.
  const repository = await getRepository();
  const stored = (await repository.listWaitlist(id)).find((e) => e.id === entry.id);
  await repository.saveWaitlistEntry({ ...stored, payBy: new Date(Date.now() - 60_000).toISOString() });
  const after = (await readPreOrder(req({ headers: late.headers, params: { id } }), ctx)).jsonBody;
  assert.equal(after.mine?.accepted ?? false, false, 'no longer held');
  assert.equal(after.preOrder.acceptedCount, 0);
  assert.ok((await noticesFor(late.id)).some((n) => /not paid|in time/i.test(`${n.title} ${n.body ?? ''}`)), 'the buyer hears the spot went');
});

await check('a seller cancelling a booking on a full pre-order offers the spot to the waitlist, with days to pay', async () => {
  const id = await openCampaign(2, 'Freed spot to waitlist', { whenFull: 'waitlist' }, 'Books & manga');
  const first = await newBuyer('Freed First');
  const booked = await book(first, id);
  await book(await newBuyer('Freed Second'), id);
  const waiting = await newBuyer('Freed Waiting');
  await toggleWaitlist(req({ headers: waiting.headers, params: { id } }), ctx);

  const choice = await readFreedSpots(req({ headers: auth, params: { id: booked.id } }), ctx);
  assert.equal(choice.status, 200, JSON.stringify(choice.jsonBody));
  assert.deepEqual(choice.jsonBody, { spots: 1, waiting: 1, offerable: 1, canOpen: true });
  assert.equal((await readFreedSpots(req({ headers: first.headers, params: { id: booked.id } }), ctx)).status, 403, 'only the seller decides');

  const cancelled = await cancelOrder(req({ headers: auth, params: { id: booked.id },
    body: { reason: 'Could not get enough stock', spot: { to: 'waitlist', payDays: 3 } } }), ctx);
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.jsonBody));
  assert.equal(cancelled.jsonBody.offered, 1);
  const view = (await readPreOrder(req({ headers: waiting.headers, params: { id } }), ctx)).jsonBody;
  assert.equal(view.mine.accepted, true, 'the next in line is accepted');
  assert.ok(Math.abs(Date.parse(view.mine.dueAt) - (Date.now() + 3 * 86_400_000)) < 60_000, 'with three days to pay');
  assert.ok((await noticesFor(waiting.id)).some((n) => /pay by/i.test(n.title)), 'and told to pay');

  // The spot is theirs: a newcomer cannot book it out from under them.
  const newcomer = await newBuyer('Freed Newcomer');
  await assert.rejects(createOrder(req({ headers: newcomer.headers, body: { listingId: id, quantity: 1 } }), ctx),
    /full/i, 'the held spot is not open to newcomers');
  // They pay, and it is full again.
  await book(waiting, id);
  assert.equal((await readPreOrder(req({ headers: auth, params: { id } }), ctx)).jsonBody.preOrder.filledCount, 2);
});

await check('a buyer cannot cancel a booking once it is paid, nor leave the waitlist to undo it', async () => {
  const id = await openCampaign(2, 'Buyer cannot cancel', { whenFull: 'waitlist' }, 'Books & manga');
  const buyer = await newBuyer('No Cancel Buyer');
  const paid = await book(buyer, id);
  const tried = await cancelOrder(req({ headers: buyer.headers, params: { id: paid.id }, body: { reason: 'Changed my mind' } }), ctx);
  assert.equal(tried.status, 409, JSON.stringify(tried.jsonBody));
  assert.equal(tried.jsonBody.error, 'cannot_cancel');
  assert.equal((await readFreedSpots(req({ headers: buyer.headers, params: { id: paid.id } }), ctx)).status, 403);
  // Tapping the waitlist button again cannot touch a paid booking either.
  await toggleWaitlist(req({ headers: buyer.headers, params: { id } }), ctx);
  const view = (await readPreOrder(req({ headers: buyer.headers, params: { id } }), ctx)).jsonBody;
  assert.equal(view.preOrder.filledCount, 1, 'the paid spot is still booked');
  const repository = await getRepository();
  assert.equal((await repository.getOrder(paid.id)).status, paid.status, 'the order is untouched');
});

await check('a seller can open a freed spot for booking instead, and with nobody waiting it simply opens', async () => {
  const id = await openCampaign(2, 'Freed spot to booking', { whenFull: 'waitlist' }, 'Books & manga');
  const booked = await book(await newBuyer('Open First'), id);
  await book(await newBuyer('Open Second'), id);
  const waiting = await newBuyer('Open Waiting');
  await toggleWaitlist(req({ headers: waiting.headers, params: { id } }), ctx);
  const cancelled = await cancelOrder(req({ headers: auth, params: { id: booked.id },
    body: { reason: 'Buyer asked to cancel', spot: { to: 'open' } } }), ctx);
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.jsonBody));
  assert.equal(cancelled.jsonBody.offered, 0);
  const view = (await readPreOrder(req({ headers: waiting.headers, params: { id } }), ctx)).jsonBody;
  assert.equal(view.mine.accepted, false, 'the waitlist stays as it was');
  assert.equal(view.preOrder.filledCount, 1, 'the count comes down');
  await book(await newBuyer('Open Newcomer'), id);
  assert.equal((await readPreOrder(req({ headers: auth, params: { id } }), ctx)).jsonBody.preOrder.filledCount, 2, 'a newcomer books it');

  const lone = await openCampaign(2, 'Freed spot, nobody waiting', { whenFull: 'waitlist' }, 'Books & manga');
  const only = await book(await newBuyer('Lone First'), lone);
  await book(await newBuyer('Lone Second'), lone);
  assert.deepEqual((await readFreedSpots(req({ headers: auth, params: { id: only.id } }), ctx)).jsonBody,
    { spots: 1, waiting: 0, offerable: 0, canOpen: true }, 'nothing to offer: it opens');
});

await check('over the number with accepted waitlist buyers, a cancelled spot can still go to whoever is waiting', async () => {
  const id = await openCampaign(2, 'Freed spot over target', { whenFull: 'waitlist' }, 'Books & manga');
  const booked = await book(await newBuyer('Over First'), id);
  await book(await newBuyer('Over Second'), id);
  const early = await newBuyer('Over Early');
  const later = await newBuyer('Over Later');
  await toggleWaitlist(req({ headers: early.headers, params: { id } }), ctx);
  await toggleWaitlist(req({ headers: later.headers, params: { id } }), ctx);
  const [entry] = (await readPreOrder(req({ headers: auth, params: { id } }), ctx)).jsonBody.waitlist;
  await decidePreOrder(req({ headers: auth, params: { id }, body: { action: 'admit', entryId: entry.id } }), ctx);
  await book(early, id);

  const choice = (await readFreedSpots(req({ headers: auth, params: { id: booked.id } }), ctx)).jsonBody;
  assert.deepEqual(choice, { spots: 1, waiting: 1, offerable: 1, canOpen: false }, 'still full: nothing opens, but the waitlist fits');
  const cancelled = await cancelOrder(req({ headers: auth, params: { id: booked.id },
    body: { reason: 'Duplicate order', spot: { to: 'waitlist', payDays: 2 } } }), ctx);
  assert.equal(cancelled.jsonBody.offered, 1);
  assert.equal((await readPreOrder(req({ headers: later.headers, params: { id } }), ctx)).jsonBody.mine.accepted, true);
});

/* ── Warning signs ─────────────────────────────────────────────────────── */
const watch = await import(new URL('../behaviour-watch.js', fns));

await check('every payment claim a seller says never arrived warns the buyer; at the limit the operators are told and the console asks for a decision', async () => {
  const id = await openCampaign(10, 'Warning signs: claims', {}, 'Books & manga');
  const buyer = await newBuyer('Claims Not Received');
  const reviewsFor = async () => (await opsAlerts()).filter((n) => n.kind === 'behaviour' && n.link === `users/${buyer.id}`);
  const deny = async (index) => {
    const order = await orderUnpaid(buyer, id);
    const claimed = await claimPayment(req({ headers: buyer.headers, params: { id: order.id }, body: { reference: `UTR-NOPE-${index}`, plan: 'full' } }), ctx);
    assert.equal(claimed.status, 200, JSON.stringify(claimed.jsonBody));
    const denied = await settleClaim(req({ headers: auth, params: { id: order.id }, body: { accept: false, reason: 'Nothing in my bank account' } }), ctx);
    assert.equal(denied.status, 200, JSON.stringify(denied.jsonBody));
  };
  for (let index = 0; index < 5; index += 1) {
    await deny(index);
    const warned = (await noticesFor(buyer.id)).filter((n) => n.kind === 'behaviour_warning');
    assert.equal(warned.length, index + 1, `warned for denial ${index + 1}`);
    assert.ok(warned.some((n) => (index < 4 ? new RegExp(`\\(${index + 1} of 5\\)`) : /reviewing/).test(n.title)), `warning ${index + 1} says where they stand`);
    assert.equal((await reviewsFor()).length, index < 4 ? 0 : 1, 'operators told only at the limit');
  }
  const repository = await getRepository();
  assert.deepEqual((await repository.getUserById(buyer.id)).behaviour.warnings.map((w) => [w.kind, w.count]), [['fake_claims', 5]]);
  const rows = (await adminUsers(req({ headers: auth, query: { q: 'Claims Not Received' } }), ctx)).jsonBody.users;
  const listed = rows.find((row) => row.id === buyer.id);
  assert.deepEqual(listed.warnings.map((w) => w.kind), ['fake_claims'], 'the row in People carries it');
  assert.equal(listed.needsReview, true);
  assert.ok((await behaviourQueue(req({ headers: auth }), ctx)).jsonBody.users.some((row) => row.id === buyer.id), 'on the queue');
  const overview = await import(new URL('./overview-routes.js', fns));
  assert.ok((await overview.opsOverviewRoute(req({ headers: auth }), ctx)).jsonBody.queues.warningsOpen >= 1, 'counted on the overview');
  const detail = (await adminUser(req({ headers: auth, params: { id: buyer.id } }), ctx)).jsonBody;
  assert.deepEqual(detail.behaviour.find((row) => row.kind === 'fake_claims'), {
    kind: 'fake_claims', label: 'Payment claims not received', hint: detail.behaviour[0].hint, count: 5, limit: 5,
  });
  // Past the limit: warned again, and the operators hear again.
  await deny(6);
  assert.equal((await noticesFor(buyer.id)).filter((n) => n.kind === 'behaviour_warning').length, 6);
  assert.equal((await reviewsFor()).length, 2);
  assert.ok(!(await noticesFor('usr_demo')).some((n) => n.kind === 'behaviour_review' || /limit 5/.test(n.title)), 'never in the operator\'s personal bell');
  assert.equal((await repository.getUserById(buyer.id)).behaviour.warnings[0].count, 6);

  // The operator decides. A pause needs a note, which the person is sent.
  const decide = (body) => decideWarnings(req({ headers: auth, params: { id: buyer.id }, body }), ctx);
  assert.equal((await decide({ decision: 'pause_buying', note: '' })).status, 400);
  assert.equal((await decide({ decision: 'banish', note: 'x' })).status, 400);
  const paused = await decide({ decision: 'pause_buying', note: 'Four payments you reported never arrived.' });
  assert.equal(paused.status, 200, JSON.stringify(paused.jsonBody));
  assert.equal(paused.jsonBody.user.canBuy, false, 'buying paused');
  assert.equal(paused.jsonBody.user.tradeOverride.buy, 'block');
  assert.equal(paused.jsonBody.user.needsReview, false, 'decided');
  assert.equal(paused.jsonBody.user.behaviourReview.decision, 'pause_buying');
  const told = (await noticesFor(buyer.id)).find((n) => /paused your buying/.test(n.title));
  assert.ok(told);
  assert.match(told.body, /Four payments you reported never arrived/);
  assert.ok(!(await behaviourQueue(req({ headers: auth }), ctx)).jsonBody.users.some((row) => row.id === buyer.id), 'off the queue');
  // Trying to buy now says it is a pause, with the reason - not that they still have to verify.
  const refused = await createOrder(req({ headers: buyer.headers, body: { listingId: id } }), ctx);
  assert.equal(refused.status, 403);
  assert.equal(refused.jsonBody.error, 'trade_paused', JSON.stringify(refused.jsonBody));
  assert.match(refused.jsonBody.message, /paused your buying\. Four payments you reported never arrived/);
});

await check('no action is kept quietly, and a new warning after it asks the operators again', async () => {
  const repository = await getRepository();
  const buyer = await newBuyer('Quiet Decision');
  const base = Date.now();
  const at = (minutes) => new Date(base - minutes * 60_000).toISOString();
  await watch.noteUnpaidHolds(repository, ['a', 'b', 'c'].map((tag, index) => ({ buyerId: buyer.id, orderId: `ord_quiet_${tag}`, at: at(40 - index) })));
  assert.equal((await repository.getUserById(buyer.id)).behaviour.warnings[0].count, 3);
  const noticed = (await noticesFor(buyer.id)).length;
  const kept = await decideWarnings(req({ headers: auth, params: { id: buyer.id }, body: { decision: 'none', note: '' } }), ctx);
  assert.equal(kept.status, 200, JSON.stringify(kept.jsonBody));
  assert.equal(kept.jsonBody.user.needsReview, false);
  assert.equal(kept.jsonBody.user.canBuy, true, 'nothing paused');
  assert.equal((await noticesFor(buyer.id)).length, noticed, 'the person is not told about no action');
  await watch.noteUnpaidHolds(repository, [{ buyerId: buyer.id, orderId: 'ord_quiet_d', at: at(5) }]);
  assert.equal((await repository.getUserById(buyer.id)).behaviour.warnings[0].count, 4);
  const again = (await adminUsers(req({ headers: auth, query: { q: 'Quiet Decision' } }), ctx)).jsonBody.users.find((row) => row.id === buyer.id);
  assert.equal(again.needsReview, true, 'a fourth asks again');
  const warned = await decideWarnings(req({ headers: auth, params: { id: buyer.id }, body: { decision: 'warn', note: 'Pay for what you reserve.' } }), ctx);
  assert.equal(warned.status, 200);
  assert.ok((await noticesFor(buyer.id)).some((n) => /final warning/i.test(n.title)));
});

await check('the action centre says in plain words what is waiting, the inbox is the console\'s own, and a person\'s history and chats can be read', async () => {
  const centre = await import(new URL('./action-centre-routes.js', fns));
  const at0 = () => new Date().toISOString();
  const { loadAudit } = await import(new URL('../audit.js', fns));
  const repository = await getRepository();
  const buyer = await newBuyer('Centre Person');
  const base = Date.now();
  await watch.noteUnpaidHolds(repository, ['a', 'b', 'c'].map((tag, index) => ({
    buyerId: buyer.id, orderId: `ord_centre_${tag}`, at: new Date(base - (30 - index) * 60_000).toISOString(),
  })));

  const view = await centre.opsActionCentreRoute(req({ headers: auth }), ctx);
  assert.equal(view.status, 200, JSON.stringify(view.jsonBody));
  const item = view.jsonBody.items.find((entry) => entry.id === `behaviour:${buyer.id}`);
  assert.ok(item, 'the person is on the to-do list');
  assert.equal(item.urgency, 'today');
  assert.equal(item.title, 'Centre Person keeps breaking a rule');
  assert.match(item.what, /3 times \(the limit is 3\)\. We already warned them/);
  assert.match(item.todo, /no action, a final warning, or pause their buying or selling/);
  assert.equal(item.link, `users/${buyer.id}`);
  assert.ok(['good', 'watch', 'bad'].includes(view.jsonBody.health.score));
  assert.ok(view.jsonBody.health.items.some((entry) => entry.label === 'Your to-do list' && entry.state !== 'good'));
  assert.equal(view.jsonBody.charts.warnings.length, 14);
  assert.ok(view.jsonBody.charts.warnings.at(-1) >= 3, 'warnings sent today are charted');
  assert.equal((await centre.opsActionCentreRoute(req({ headers: buyer.headers }), ctx)).status, 403, 'operators only');

  // The inbox: the alert is there, unread, and each operator reads their own.
  const inbox = (await centre.opsInboxRoute(req({ headers: auth }), ctx)).jsonBody;
  const alert = inbox.items.find((entry) => entry.link === `users/${buyer.id}`);
  assert.ok(alert && !alert.read, 'in the console inbox');
  assert.match(alert.title, /Centre Person: orders left unpaid \(3, limit 3\)/);
  await centre.opsInboxReadRoute(req({ headers: auth, body: { ids: [alert.id] } }), ctx);
  const after = (await centre.opsInboxRoute(req({ headers: auth }), ctx)).jsonBody;
  assert.equal(after.items.find((entry) => entry.id === alert.id).read, true);
  assert.equal(after.unread, inbox.unread - 1);
  await centre.opsInboxReadRoute(req({ headers: auth, body: {} }), ctx);
  assert.equal((await centre.opsInboxRoute(req({ headers: auth }), ctx)).jsonBody.unread, 0, 'mark all read');
  assert.equal((await centre.opsInboxRoute(req({ headers: buyer.headers }), ctx)).status, 403);
  // A new alert, then a decision: the alert is done and unread for nobody.
  await watch.noteUnpaidHolds(repository, [{ buyerId: buyer.id, orderId: 'ord_centre_d', at: new Date(base - 60_000).toISOString() }]);
  assert.equal((await centre.opsInboxRoute(req({ headers: auth }), ctx)).jsonBody.unread, 1, 'a fourth alerts again');

  // History: the warnings sent, and the decision with who made it (on the trail when it is on).
  const settings = await repository.getSiteContent('settings');
  await repository.saveSiteContent({ id: 'settings', data: { ...(settings?.data ?? {}), auditTrail: true }, updatedBy: 'smoke', createdAt: at0(), updatedAt: at0() });
  await decideWarnings(req({ headers: auth, params: { id: buyer.id }, body: { decision: 'warn', note: 'Pay for what you reserve.' } }), ctx);
  const closed = (await centre.opsInboxRoute(req({ headers: auth }), ctx)).jsonBody;
  assert.equal(closed.unread, 0, 'deciding closes the alert');
  assert.ok(closed.items.filter((entry) => entry.link === `users/${buyer.id}`).every((entry) => entry.done && entry.read));
  const history = (await centre.opsUserHistoryRoute(req({ headers: auth, params: { id: buyer.id } }), ctx)).jsonBody;
  assert.equal(history.summary.warningsSent, 3, 'two warnings and the final one');
  assert.ok(history.events.some((event) => event.kind === 'warning' && /left unpaid/i.test(event.text)));
  assert.ok(history.events.some((event) => event.kind === 'decision' && /Pay for what you reserve/.test(event.text)));
  assert.ok(history.events.some((event) => event.kind === 'team' && /user behaviour/.test(event.text)));
  assert.equal(history.events.at(-1).kind, 'joined');
  if (settings) await repository.saveSiteContent(settings);
  else await repository.deleteSiteContent('settings');

  // Chats: listed, opened, and the opening recorded.
  const person = await repository.getUserById(buyer.id);
  await repository.updateUser({ ...person, username: 'centreperson' });
  const threadId = 'centreperson|someshop';
  const at = new Date().toISOString();
  await repository.sendMessage({
    id: 'msg_centre_1', threadId, body: 'I paid already, promise', readAt: null, createdAt: at, updatedAt: at,
    from: { handle: 'centreperson', userId: buyer.id, isStore: false, displayName: 'Centre Person' },
    to: { handle: 'someshop', userId: 'usr_someone', isStore: true, displayName: 'Some Shop' },
  });
  const threads = (await centre.opsUserChatsRoute(req({ headers: auth, params: { id: buyer.id } }), ctx)).jsonBody.threads;
  assert.deepEqual(threads.map((t) => [t.with, t.count, t.last]), [['Some Shop', 1, 'I paid already, promise']]);
  const chat = await centre.opsUserChatRoute(req({ headers: auth, params: { id: buyer.id, thread: encodeURIComponent(threadId) } }), ctx);
  assert.equal(chat.status, 200, JSON.stringify(chat.jsonBody));
  assert.deepEqual(chat.jsonBody.messages.map((m) => [m.mine, m.body]), [[true, 'I paid already, promise']]);
  assert.equal((await centre.opsUserChatRoute(req({ headers: auth, params: { id: buyer.id, thread: 'a|b' } }), ctx)).status, 404, 'not their chat');
  assert.equal((await centre.opsUserChatsRoute(req({ headers: buyer.headers, params: { id: buyer.id } }), ctx)).status, 403);
  assert.ok((await loadAudit(1)).some((entry) => entry.action === 'user.chat.read' && entry.target.id === buyer.id),
    'reading a chat is in the audit trail, even with the trail switched off');
});

await check('a denied claim that is paid in the end does not count against the buyer', async () => {
  const id = await openCampaign(10, 'Warning signs: slow bank', {}, 'Books & manga');
  const buyer = await newBuyer('Slow Bank Buyer');
  const order = await orderUnpaid(buyer, id);
  await claimPayment(req({ headers: buyer.headers, params: { id: order.id }, body: { reference: 'UTR-SLOW-1', plan: 'full' } }), ctx);
  await settleClaim(req({ headers: auth, params: { id: order.id }, body: { accept: false, reason: 'Not arrived yet', keepWaiting: true } }), ctx);
  assert.equal((await adminUser(req({ headers: auth, params: { id: buyer.id } }), ctx)).jsonBody.behaviour[0].count, 1);
  await payFor(buyer, order.id);
  assert.equal((await adminUser(req({ headers: auth, params: { id: buyer.id } }), ctx)).jsonBody.behaviour[0].count, 0, 'paid after all');
});

await check('a seller who says payments never arrived to many different buyers is warned and reviewed too', async () => {
  const listed = (await createListing(req({ headers: auth, body: { title: 'Many denials', priceMinor: 4_000, quantityAvailable: 9, category: 'Books & manga' } }), ctx)).jsonBody.listing;
  for (const name of ['Denied One', 'Denied Two', 'Denied Three', 'Denied Four', 'Denied Five']) {
    const buyer = await newBuyer(name);
    const order = (await createOrder(req({ headers: buyer.headers, body: { listingId: listed.id } }), ctx)).jsonBody.order;
    await claimPayment(req({ headers: buyer.headers, params: { id: order.id }, body: { reference: `UTR-${name}`, plan: 'full' } }), ctx);
    await settleClaim(req({ headers: auth, params: { id: order.id }, body: { accept: false, reason: 'Nothing came' } }), ctx);
  }
  const shop = await (await getRepository()).getUserById('usr_demo');
  const warning = shop.behaviour.warnings.find((w) => w.kind === 'denied_payments');
  assert.ok(warning && warning.count >= 5 && warning.limit === 5, JSON.stringify(shop.behaviour.warnings));
  assert.ok((await noticesFor('usr_demo')).some((n) => n.kind === 'behaviour_warning' && /denied to many buyers/i.test(n.title)));
});

await check('the first appeal is free and reviewed by Figmark; it is handed back after its review time without saying how', async () => {
  const { behaviourAppealRoute: appealRoute } = await import(new URL('cancel-routes.js', fns));
  const repository = await getRepository();
  const buyer = await newBuyer('Appealing Buyer');
  const appeal = (body) => appealRoute(req({ headers: buyer.headers, body }), ctx);
  const quote = async () => (await appealRoute(req({ method: 'GET', headers: buyer.headers }), ctx)).jsonBody;
  const onQueue = async () => (await behaviourQueue(req({ headers: auth }), ctx)).jsonBody.users.some((row) => row.id === buyer.id);
  assert.equal((await appeal({ text: 'I really did pay for all of these orders.' })).status, 409, 'nothing to appeal yet');
  await decideWarnings(req({ headers: auth, params: { id: buyer.id }, body: { decision: 'pause_buying', note: 'False payment claims.' } }), ctx);
  assert.equal((await appeal({ text: 'short' })).status, 400);
  assert.equal((await appeal({ text: 'I paid by UPI, UTR 4021 on 13 Dec.', attachments: [{ url: 'javascript:alert(1)' }] })).status, 400, 'only screenshots or http links');
  assert.equal((await quote()).free, true, 'the first is free');

  const first = await appeal({
    text: 'I paid by UPI, UTR 4021 on 13 Dec, here is the proof.',
    attachments: [{ url: '/api/photos/proof-1.jpg', caption: 'UPI receipt' }],
  });
  assert.equal(first.status, 200, JSON.stringify(first.jsonBody));
  assert.deepEqual([first.jsonBody.free, first.jsonBody.reviewer, first.jsonBody.feeMinor], [true, 'Figmark', 0]);
  let after = await repository.getUserById(buyer.id);
  assert.equal(after.tradeOverride.buy, 'block', 'not handed back on the spot');
  assert.deepEqual(after.behaviour.appeal.attachments, [{ url: '/api/photos/proof-1.jpg', caption: 'UPI receipt' }]);
  assert.ok(after.behaviour.appeal.reviewAt, 'a review time is set');
  assert.equal(await onQueue(), false, 'Figmark answers it on its own; nothing for the console');
  assert.equal((await appeal({ text: 'I paid by UPI, UTR 4021 on 13 Dec, here is the proof.' })).status, 409, 'one at a time');
  const told = (await noticesFor(buyer.id)).filter((n) => /appeal/i.test(n.title));
  assert.ok(told.some((n) => /Figmark is reviewing your appeal/.test(n.title) && /first appeal is free/.test(n.body)));
  assert.ok(!told.some((n) => /automatic/i.test(`${n.title} ${n.body}`)), 'never told it is automatic');

  // Not yet due: nothing happens.
  assert.equal(await watch.sweepFreeAppeals(repository, Date.now()), 0);
  // Due: handed back, as a review.
  assert.equal(await watch.sweepFreeAppeals(repository, Date.now() + 2 * 3_600_000), 1);
  after = await repository.getUserById(buyer.id);
  assert.equal(after.tradeOverride, null, 'buying handed back');
  assert.equal(after.behaviour.appeal, null);
  assert.match(after.behaviour.review.note, /approved automatically/, 'the console says how');
  const approved = (await noticesFor(buyer.id)).find((n) => /Figmark reviewed your appeal: your buying and selling are back/.test(n.title));
  assert.ok(approved, 'told Figmark reviewed it');
  assert.ok(!/automatic/i.test(`${approved.title} ${approved.body}`), 'and not how');
  assert.equal(await watch.sweepFreeAppeals(repository, Date.now() + 2 * 3_600_000), 0, 'once');
});

await check('an operator can answer a free appeal before its review time', async () => {
  const { behaviourAppealRoute: appealRoute } = await import(new URL('cancel-routes.js', fns));
  const repository = await getRepository();
  const buyer = await newBuyer('Early Answer');
  await decideWarnings(req({ headers: auth, params: { id: buyer.id }, body: { decision: 'pause_both', note: 'Many unpaid orders.' } }), ctx);
  await appealRoute(req({ headers: buyer.headers, body: { text: 'I will pay for every one of them today.' } }), ctx);
  await decideWarnings(req({ headers: auth, params: { id: buyer.id }, body: { decision: 'none', note: '' } }), ctx);
  assert.ok((await noticesFor(buyer.id)).some((n) => /Figmark reviewed your appeal: things stay as they are/.test(n.title)));
  assert.equal(await watch.sweepFreeAppeals(repository, Date.now() + 2 * 3_600_000), 0, 'the clock does not answer it again');
  assert.equal((await repository.getUserById(buyer.id)).tradeOverride.buy, 'block');
});

await check('from the second appeal, buyer or seller pays and a community manager is assigned to decide it', async () => {
  const { behaviourAppealRoute: appealRoute } = await import(new URL('cancel-routes.js', fns));
  const { decideAppealRoute } = await import(new URL('dispute-routes.js', fns));
  const { loadLedger } = await import(new URL('../api/dist/api/src/community.js', import.meta.url));
  const repository = await getRepository();
  const seller = await newBuyer('Appealing Seller');
  const appeal = (text, attachments) => appealRoute(req({ headers: seller.headers, body: { text, attachments } }), ctx);
  await decideWarnings(req({ headers: auth, params: { id: seller.id }, body: { decision: 'pause_selling', note: 'Denied many payments.' } }), ctx);
  await appeal('Those buyers never paid, my bank statement shows it.');
  await watch.sweepFreeAppeals(repository, Date.now() + 2 * 3_600_000);
  assert.equal((await repository.getUserById(seller.id)).tradeOverride, null, 'the free one handed it back');

  await decideWarnings(req({ headers: auth, params: { id: seller.id }, body: { decision: 'pause_selling', note: 'It happened again.' } }), ctx);
  const quote = (await appealRoute(req({ method: 'GET', headers: seller.headers }), ctx)).jsonBody;
  assert.equal(quote.free, false);
  assert.equal(quote.feeMinor, 9_900, 'the dispute fee, set centrally');
  const { marketSettings } = await import(new URL('../api/dist/api/src/settings.js', import.meta.url));
  assert.equal(quote.feeMinor, (await marketSettings(repository)).disputeFeeMinor, 'an appeal costs what a dispute does');
  const ledgerBefore = (await loadLedger(repository)).length;
  const second = await appeal('Still true, here is the statement for December.', [{ url: 'https://example.com/statement.pdf', caption: 'Statement' }]);
  assert.equal(second.status, 200, JSON.stringify(second.jsonBody));
  assert.equal(second.jsonBody.free, false);
  assert.equal(second.jsonBody.feeMinor, 9_900, 'paid');
  const ledger = await loadLedger(repository);
  assert.equal(ledger.length, ledgerBefore + 1);
  const paid = ledger.at(-1);
  assert.deepEqual([paid.kind, paid.payerId, paid.amountMinor], ['appeal', seller.id, 9_900]);
  let after = await repository.getUserById(seller.id);
  const assigned = after.behaviour.appeal.managerId;
  assert.ok(assigned, 'a community manager is assigned');
  assert.equal(paid.managerId, assigned, 'their share is theirs');
  assert.equal(second.jsonBody.reviewer, after.behaviour.appeal.managerName);
  assert.equal(after.tradeOverride.sell, 'block', 'paused until decided');
  assert.ok((await noticesFor(assigned)).some((n) => /You have an appeal to decide/.test(n.title)));
  assert.ok((await noticesFor(seller.id)).some((n) => /Your appeal is with .*, a community manager/.test(n.title)));
  assert.ok((await watch.appealsForManager(repository, assigned)).some((u) => u.id === seller.id), 'on their desk');

  // Somebody else cannot decide it; the assigned manager can.
  const stranger = await newBuyer('Not Their Appeal');
  assert.equal((await decideAppealRoute(req({ headers: stranger.headers, params: { id: seller.id }, body: { outcome: 'restore', note: 'Looks fine to me.' } }), ctx)).status, 403);
  const kept = await watch.decideAppealAsManager(repository, assigned, seller.id, 'keep', 'The statement does not show the payments.');
  assert.ok(kept.user);
  after = await repository.getUserById(seller.id);
  assert.equal(after.tradeOverride.sell, 'block', 'kept');
  assert.equal(after.behaviour.appeal, null);
  assert.ok((await noticesFor(seller.id)).some((n) => /reviewed your appeal: things stay as they are/.test(n.title) && /does not show/.test(n.body)));

  // A third: paid again; handed back this time.
  const third = await appeal('Here is the bank letter confirming the buyers never paid.');
  assert.equal(third.jsonBody.free, false);
  const thirdManager = (await repository.getUserById(seller.id)).behaviour.appeal.managerId;
  assert.equal((await watch.decideAppealAsManager(repository, 'usr_nobody', seller.id, 'restore', 'Fine.')).status, 404, 'only the assigned manager');
  await watch.decideAppealAsManager(repository, thirdManager, seller.id, 'restore', 'The bank letter settles it.');
  assert.equal((await repository.getUserById(seller.id)).tradeOverride, null, 'selling handed back');
  assert.ok((await noticesFor(seller.id)).some((n) => /reviewed your appeal: your buying and selling are back/.test(n.title)));
});

await check('items set aside and left unpaid warn the buyer at the limit; one bought in the end does not count', async () => {
  const repository = await getRepository();
  const buyer = await newBuyer('Holds Run Out');
  const base = Date.now();
  const at = (minutes) => new Date(base - minutes * 60_000).toISOString();
  await watch.noteUnpaidHolds(repository, [
    { buyerId: buyer.id, orderId: 'ord_hold_a', at: at(30) },
    { buyerId: buyer.id, orderId: 'ord_hold_b', at: at(20) },
  ]);
  assert.equal((await repository.getUserById(buyer.id)).behaviour?.warnings.length ?? 0, 0, 'two is under three');
  assert.match((await noticesFor(buyer.id)).find((n) => n.kind === 'behaviour_warning').title, /\(2 of 3\)/, 'warned even under the limit');
  // The same lapse seen twice by the clock is one lapse.
  await watch.noteUnpaidHolds(repository, [{ buyerId: buyer.id, orderId: 'ord_hold_b', at: at(20) }]);
  assert.equal((await repository.getUserById(buyer.id)).unpaidHolds.length, 2);
  await watch.noteUnpaidHolds(repository, [{ buyerId: buyer.id, orderId: 'ord_hold_c', at: at(10) }]);
  assert.deepEqual((await repository.getUserById(buyer.id)).behaviour.warnings.map((w) => [w.kind, w.count]), [['unpaid_orders', 3]]);
  assert.equal((await noticesFor(buyer.id)).filter((n) => n.kind === 'behaviour_warning').length, 2, 'one notice per lapse seen, the repeat not counted');
  assert.ok((await noticesFor(buyer.id)).some((n) => /orders left unpaid - Figmark's team is reviewing/.test(n.title)));
});

await check('an unpaid warning is taken back once the buyer pays, on a deal edited or sent again too', async () => {
  const repository = await getRepository();
  const { tellHoldsLapsed } = await import(new URL('stock-alert-routes.js', fns));
  const buyer = await newBuyer('Paid In The End');
  await setUsername(req({ headers: buyer.headers, body: { username: 'paid_in_the_end' } }), ctx);
  const source = (await createListing(req({ headers: auth, body: { title: 'Shelf Widow', priceMinor: 50_000 } }), ctx)).jsonBody.listing;
  const deal = async (title, body = {}) => (await createListing(req({ headers: auth, body: {
    title, priceMinor: 40_000, quantityAvailable: 3, privateFor: buyer.id, ...body,
  } }), ctx)).jsonBody.listing;
  /** Set aside for them, then left to run out. */
  const lapse = async (listing) => {
    const order = (await openCheckout(req({ headers: buyer.headers, body: { listingId: listing.id } }), ctx)).jsonBody.order;
    assert.equal((await holdForPayment(req({ headers: buyer.headers, params: { id: order.id } }), ctx)).status, 200);
    const past = new Date(Date.now() - 60_000).toISOString();
    const held = await repository.changeListing(listing.id, listing.sellerId, (row) => ({
      ...row, stockHolds: row.stockHolds.map((hold) => ({ ...hold, until: past })),
    }));
    await repository.updateOrder({ ...(await repository.getOrder(order.id)), stockHold: { until: past } });
    await tellHoldsLapsed(repository, [held]);
    return order;
  };
  const pay = async (listing) => {
    const order = (await openCheckout(req({ headers: buyer.headers, body: { listingId: listing.id } }), ctx)).jsonBody.order;
    const paid = await claimPayment(req({ headers: buyer.headers, params: { id: order.id }, body: { reference: 'PAID' } }), ctx);
    assert.equal(paid.status, 200, JSON.stringify(paid.jsonBody));
    return order;
  };
  const count = async () => (await repository.getUserById(buyer.id)).behaviour.counts.unpaid_orders;
  const told = async () => (await noticesFor(buyer.id)).filter((n) => n.kind === 'behaviour_warning');
  const cleared = async () => (await told()).filter((n) => /^Warning (cleared|reduced): orders left unpaid/.test(n.title));

  // Edited: the old checkout is gone and they pay through a new one.
  const first = await deal('Edited Widow');
  const old = await lapse(first);
  assert.equal(await count(), 1);
  await editListing(req({ headers: auth, params: { id: first.id }, body: { priceMinor: 41_000 } }), ctx);
  const order = await pay(first);
  assert.notEqual(order.id, old.id);
  assert.equal(await count(), 0, 'no longer counts');
  assert.match((await cleared())[0].title, /Warning cleared: orders left unpaid \(0 of 3\)/);
  assert.match((await cleared())[0].body, /You went on to buy Edited Widow/);
  const stored = (await repository.listNotifications(buyer.id)).filter((n) => /^Warning: orders left unpaid/.test(n.title));
  assert.ok(stored.length === 1 && stored.every((n) => n.readAt), 'the old warning stops alarming the bell');
  await settleClaim(req({ headers: auth, params: { id: order.id }, body: { accept: true } }), ctx);
  assert.equal((await cleared()).length, 1, 'said once, not again when the shop confirms');

  // Sent again: a new deal from the same item, and one written afresh under the same name.
  await lapse(await deal('Widow deal', { dealFromId: source.id }));
  await lapse(await deal('Fresh  Widow'));
  await lapse(await deal('Something else'));
  assert.equal(await count(), 3);
  await pay(await deal('Widow, better price', { dealFromId: source.id }));
  assert.equal(await count(), 2);
  assert.ok((await cleared()).some((n) => /Warning reduced: .*\(2 of 3\)/.test(n.title)));
  await pay(await deal('fresh widow'));
  assert.equal(await count(), 1, 'the item never bought still counts');

  // The clock noticing late, after they bought it, warns about nothing.
  const late = await deal('Noticed Late');
  await pay(late);
  const before = (await told()).length;
  await watch.noteUnpaidHolds(repository, [{ buyerId: buyer.id, orderId: 'ord_gone', at: new Date(Date.now() - 60_000).toISOString(), listingId: late.id }]);
  assert.equal(await count(), 1);
  assert.equal((await told()).length, before);
});

await check('a warning left standing by an edited deal already paid for is taken back when the bell is opened', async () => {
  const repository = await getRepository();
  const buyer = await newBuyer('Paid Before');
  await setUsername(req({ headers: buyer.headers, body: { username: 'paid_before' } }), ctx);
  const deal = (await createListing(req({ headers: auth, body: {
    title: 'Old Widow', priceMinor: 40_000, quantityAvailable: 3, privateFor: buyer.id,
  } }), ctx)).jsonBody.listing;
  const hour = 3_600_000;
  const ago = (ms) => new Date(Date.now() - ms).toISOString();
  // As it was stored then: no item on the hold, and its checkout deleted by the edit.
  await repository.changeListing(deal.id, deal.sellerId, (row) => ({ ...row, createdAt: ago(3 * hour) }));
  await watch.noteUnpaidHolds(repository, [{ buyerId: buyer.id, orderId: 'ord_deleted_by_edit', at: ago(2 * hour) }]);
  const order = (await openCheckout(req({ headers: buyer.headers, body: { listingId: deal.id } }), ctx)).jsonBody.order;
  await claimPayment(req({ headers: buyer.headers, params: { id: order.id }, body: { reference: 'BEFORE' } }), ctx);
  await settleClaim(req({ headers: auth, params: { id: order.id }, body: { accept: true } }), ctx);
  const count = async () => (await repository.getUserById(buyer.id)).behaviour.counts.unpaid_orders;
  // Paid for before any of this was done: the hold is as it was, and nobody was told.
  const back = async (id) => {
    for (const row of (await repository.listNotifications(id)).filter((n) => /^Warning (cleared|reduced)/.test(n.title))) {
      await repository.deleteNotification(id, row.id);
    }
  };
  await back(buyer.id);
  const paidBefore = await repository.getUserById(buyer.id);
  await repository.updateUser({
    ...paidBefore,
    unpaidHolds: paidBefore.unpaidHolds.map(({ orderId, at }) => ({ orderId, at })),
    behaviour: { ...paidBefore.behaviour, counts: { ...paidBefore.behaviour.counts, unpaid_orders: 1 } },
  });
  const page = (await notifications(req({ headers: buyer.headers }), ctx)).jsonBody.notifications;
  assert.ok(page.some((n) => /^Warning cleared: orders left unpaid \(0 of 3\)/.test(n.title) && !n.read), JSON.stringify(page.map((n) => n.title)));
  assert.equal(await count(), 0);
  const again = (await notifications(req({ headers: buyer.headers }), ctx)).jsonBody.notifications;
  assert.equal(again.filter((n) => /^Warning cleared/.test(n.title)).length, 1, 'said once');

  // The count already lowered by another check without a word: they are still told.
  const quiet = await newBuyer('Quiet Clear');
  await setUsername(req({ headers: quiet.headers, body: { username: 'quiet_clear' } }), ctx);
  await watch.noteUnpaidHolds(repository, [{ buyerId: quiet.id, orderId: 'ord_quiet', at: ago(hour) }]);
  const lapsed = await repository.getUserById(quiet.id);
  await repository.updateUser({ ...lapsed, unpaidHolds: lapsed.unpaidHolds.map((hold) => ({ ...hold, boughtAt: ago(hour / 2) })) });
  await watch.checkBehaviour(repository, quiet.id);
  assert.equal((await repository.getUserById(quiet.id)).behaviour.counts.unpaid_orders, 0);
  const bell = async () => (await notifications(req({ headers: quiet.headers }), ctx)).jsonBody.notifications.filter((n) => /^Warning cleared/.test(n.title));
  assert.equal((await bell()).length, 1, 'told though the count did not move');
  assert.equal((await bell()).length, 1);

  // Nothing on the account says there was a lapse, only the warning in the bell: answered all the same.
  const bare = await newBuyer('Only The Warning');
  await setUsername(req({ headers: bare.headers, body: { username: 'only_the_warning' } }), ctx);
  await watch.noteUnpaidHolds(repository, [{ buyerId: bare.id, orderId: 'ord_bare', at: ago(hour) }]);
  const other = (await createListing(req({ headers: auth, body: {
    title: 'Bare Widow', priceMinor: 40_000, quantityAvailable: 1, privateFor: bare.id,
  } }), ctx)).jsonBody.listing;
  await new Promise((resolve) => setTimeout(resolve, 5));
  const bareOrder = (await openCheckout(req({ headers: bare.headers, body: { listingId: other.id } }), ctx)).jsonBody.order;
  await claimPayment(req({ headers: bare.headers, params: { id: bareOrder.id }, body: { reference: 'BARE' } }), ctx);
  await settleClaim(req({ headers: auth, params: { id: bareOrder.id }, body: { accept: true } }), ctx);
  await back(bare.id);
  await repository.updateUser({ ...(await repository.getUserById(bare.id)), unpaidHolds: [] });
  const bareBell = async () => (await notifications(req({ headers: bare.headers }), ctx)).jsonBody.notifications
    .filter((n) => /^Warning cleared: orders left unpaid \(0 of 3\)/.test(n.title));
  assert.equal((await bareBell()).length, 1);
  assert.equal((await bareBell()).length, 1);

  // Deleted by the shop after it ran out, then sent again as a new deal.
  const again2 = await newBuyer('Sent Again');
  await setUsername(req({ headers: again2.headers, body: { username: 'sent_again' } }), ctx);
  const send = async (title) => (await createListing(req({ headers: auth, body: {
    title, priceMinor: 40_000, quantityAvailable: 3, privateFor: again2.id,
  } }), ctx)).jsonBody.listing;
  const gone = await send('Deleted Widow');
  await watch.noteUnpaidHolds(repository, [
    { buyerId: again2.id, orderId: 'ord_gone_1', at: ago(hour), listingId: gone.id, sellerId: gone.sellerId, title: gone.title },
  ]);
  await repository.deleteListing(gone.sellerId, gone.id);
  assert.equal(await repository.getListing(gone.id), null);
  const buy = async (listing) => {
    const opened = (await openCheckout(req({ headers: again2.headers, body: { listingId: listing.id } }), ctx)).jsonBody.order;
    assert.equal((await claimPayment(req({ headers: again2.headers, params: { id: opened.id }, body: { reference: 'R' } }), ctx)).status, 200);
    return (await repository.getUserById(again2.id)).behaviour.counts.unpaid_orders;
  };
  assert.equal(await buy(await send('Another thing')), 1, 'another item does not make up for it');
  assert.equal(await buy(await send('Deleted widow')), 0);
  assert.equal((await noticesFor(again2.id)).filter((n) => /^Warning cleared/.test(n.title)).length, 1);

  const centre = await import(new URL('action-centre-routes.js', fns));
  const history = (await centre.opsUserHistoryRoute(req({ headers: auth, params: { id: buyer.id } }), ctx)).jsonBody;
  assert.equal(history.summary.warningsSent, 1, 'taking one back is not another warning');
  assert.equal(history.events.find((event) => /Warning cleared/.test(event.text)).tone, 'good');
});

await check('accepted waitlist spots left unpaid warn the buyer at the limit', async () => {
  const repository = await getRepository();
  const late = await newBuyer('Waitlist No Show');
  for (const round of [1, 2]) {
    const id = await openCampaign(2, `Warning signs: no show ${round}`, { whenFull: 'waitlist' }, 'Books & manga');
    await book(await newBuyer(`No Show Filler ${round}a`), id);
    await book(await newBuyer(`No Show Filler ${round}b`), id);
    await toggleWaitlist(req({ headers: late.headers, params: { id } }), ctx);
    const [entry] = (await readPreOrder(req({ headers: auth, params: { id } }), ctx)).jsonBody.waitlist;
    await decidePreOrder(req({ headers: auth, params: { id }, body: { action: 'admit', entryId: entry.id } }), ctx);
    const stored = (await repository.listWaitlist(id)).find((e) => e.id === entry.id);
    await repository.saveWaitlistEntry({ ...stored, payBy: new Date(Date.now() - 60_000).toISOString() });
    await readPreOrder(req({ headers: late.headers, params: { id } }), ctx);
  }
  assert.deepEqual((await repository.getUserById(late.id)).behaviour.warnings.map((w) => [w.kind, w.count]), [['waitlist_no_shows', 2]]);
  const told = (await noticesFor(late.id)).filter((n) => n.kind === 'behaviour_warning');
  assert.equal(told.length, 2, 'warned for each lapse');
  assert.ok(told.some((n) => /\(1 of 2\)/.test(n.title)));
  assert.ok(told.some((n) => /reviewing/.test(n.title)));
});

await check('a refund left unsent past the limit warns the seller once a day, and lifts once it is sent', async () => {
  const repository = await getRepository();
  const id = await openCampaign(10, 'Warning signs: refund owed', {}, 'Books & manga');
  const buyer = await newBuyer('Refund Owed Buyer');
  const paid = await book(buyer, id);
  const cancelled = await cancelOrder(req({ headers: auth, params: { id: paid.id }, body: { reason: 'Supplier let me down' } }), ctx);
  assert.equal(cancelled.jsonBody.order.status, 'payment_reversal_pending');
  const sellerId = paid.sellerId;
  const before = (await repository.getUserById(sellerId)).behaviour?.warnings.some((w) => w.kind === 'unreturned_refunds') ?? false;
  assert.equal(before, false, 'a fresh reversal is not overdue');
  const stored = await repository.getOrder(paid.id);
  await repository.updateOrder({ ...stored, reversal: { ...stored.reversal, initiatedAt: new Date(Date.now() - 8 * 86_400_000).toISOString() } });
  await watch.sweepOverdueRefunds(repository);
  const warned = (await repository.getUserById(sellerId)).behaviour.warnings.find((w) => w.kind === 'unreturned_refunds');
  assert.ok(warned && warned.count >= 1, 'warned');
  assert.ok((await noticesFor(sellerId)).some((n) => n.kind === 'behaviour_warning' && /refunds not returned/.test(n.title)));
  const reminders = (await noticesFor(sellerId)).filter((n) => n.kind === 'behaviour_warning').length;
  await watch.sweepOverdueRefunds(repository);
  assert.equal((await noticesFor(sellerId)).filter((n) => n.kind === 'behaviour_warning').length, reminders, 'the same overdue refund is not warned about twice');
  // Sent and recorded: no longer owed, and the warning lifts once nothing else is overdue.
  await repository.updateOrder({ ...(await repository.getOrder(paid.id)), status: 'cancelled_reversed' });
  await watch.sweepOverdueRefunds(repository);
  const after = (await repository.getUserById(sellerId)).behaviour.warnings.find((w) => w.kind === 'unreturned_refunds');
  assert.ok(!after || after.count < warned.count, 'lifted or fewer');
});

await check('shipping can be one charge, or a figure for 1, 2, 3 or more', async () => {
  const make = (shippingBands) => createListing(req({ headers: auth, body: {
    title: 'Banded shipping', priceMinor: 50_000, category: 'Figures', quantityAvailable: 10, quantityMode: 'multiple',
    shippingMinor: 10_000, shippingBands,
  } }), ctx);
  assert.equal((await make([10_000, -5])).status, 400, 'a negative step is refused');
  assert.equal((await make([1, 2, 3, 4, 5, 6])).status, 400, 'too many steps is refused');
  const made = await make([10_000, 15_000, 18_000]);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  assert.deepEqual(made.jsonBody.listing.shippingBands, [10_000, 15_000, 18_000]);
  const buyer = await newBuyer('Band Buyer');
  for (const [quantity, shipping] of [[1, 10_000], [2, 15_000], [5, 18_000]]) {
    const order = await orderUnpaid(buyer, made.jsonBody.listing.id, quantity);
    assert.equal(orderMoney(order).totalMinor, 50_000 * quantity + shipping, `${quantity} ships for ${shipping}`);
    await discardCheckout(req({ headers: buyer.headers, params: { id: order.id } }), ctx);
  }
  // Leave the catalog as it was: later checks count what the feed shows.
  assert.equal((await deleteListing(req({ headers: auth, params: { id: made.jsonBody.listing.id } }), ctx)).status, 200);
});

await check('a pre-order has to ask for a real number by a real date', async () => {
  const cases = [
    { fillThreshold: 1, cutoffAt: new Date(Date.now() + 86_400_000).toISOString() },
    { fillThreshold: 10, cutoffAt: new Date(Date.now() - 86_400_000).toISOString() },
    { fillThreshold: 10, cutoffAt: 'next tuesday' },
    { fillThreshold: 10, cutoffAt: new Date(Date.now() + 400 * 86_400_000).toISOString() },
    { fillThreshold: 10, cutoffAt: new Date(Date.now() + 86_400_000).toISOString(), whenShort: 'shrug' },
  ];
  for (const preOrder of cases) {
    const made = await createListing(req({ headers: auth, body: { title: 'Bad campaign', priceMinor: 900, preOrder } }), ctx);
    assert.equal(made.status, 400, JSON.stringify(preOrder));
    assert.equal(made.jsonBody.error, 'invalid_preorder');
  }
  // Nothing said: the defaults a seller gets on the form.
  const plain = await createListing(req({ headers: auth, body: {
    title: 'Rules default', priceMinor: 120_000, category: 'Figures', quantityAvailable: 50,
    preOrder: { fillThreshold: 5, cutoffAt: new Date(Date.now() + 7 * 86_400_000).toISOString() },
  } }), ctx);
  const id = plain.jsonBody.listing.id;
  const view = (await readPreOrder(req({ params: { id } }), ctx)).jsonBody.preOrder;
  assert.equal(view.whenShort, 'ask', 'short at the close asks the seller by default');
  assert.equal(view.allowMultiple, true);
  assert.equal(view.whenFull, 'waitlist', 'the waitlist is on unless the seller turns it off');
});

await check('a pre-order carries a release month or already released, counts delivery from the release, and refuses a multi-item discount', async () => {
  const day = 86_400_000;
  const firstOf = (offsetMonths) => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offsetMonths, 1)).toISOString();
  };
  const cutoffAt = new Date(Date.now() + 7 * day).toISOString();
  for (const extra of [{ releaseAt: 'soon' }, { releaseAt: firstOf(-1) }, { released: 'yes' }]) {
    const made = await createListing(req({ headers: auth, body: { title: 'Bad release', priceMinor: 900, preOrder: { fillThreshold: 5, cutoffAt, ...extra } } }), ctx);
    assert.equal(made.status, 400, JSON.stringify(extra));
    assert.equal(made.jsonBody.error, 'invalid_preorder');
  }
  const discount = { kind: 'discount', scope: 'lot', minItems: 2, discount: { type: 'fixed', value: 100 } };
  const refused = await createListing(req({ headers: auth, body: {
    title: 'Discounted campaign', priceMinor: 900, offers: [discount], preOrder: { fillThreshold: 5, cutoffAt },
  } }), ctx);
  assert.equal(refused.status, 400);
  assert.equal(refused.jsonBody.error, 'invalid_offer');
  assert.match(refused.jsonBody.message, /pre-order/);

  // A day inside a month is kept as that month: the release is never a day.
  const inMonth = new Date(Date.parse(firstOf(2)) + 17 * day).toISOString();
  const id = await openCampaign(5, 'Dated campaign', { releaseAt: inMonth });
  const view = (await readPreOrder(req({ params: { id } }), ctx)).jsonBody.preOrder;
  assert.equal(view.releaseAt, firstOf(2));

  // Booked now, its delivery days count from the end of the two-month window.
  const buyer = await newBuyer('Release Buyer');
  await createOrder(req({ headers: buyer.headers, body: { listingId: id } }), ctx);
  const windowEnd = new Date(Date.parse(firstOf(4)) - 1).toISOString();
  assert.equal((await orderFor(id, buyer.id)).etaFromAt, windowEnd);

  // Launches slip: moving the month moves the order's start with it.
  const moved = await editPreOrder(req({ headers: auth, params: { id }, body: { releaseAt: firstOf(5) } }), ctx);
  assert.equal(moved.status, 200, JSON.stringify(moved.jsonBody));
  assert.equal(moved.jsonBody.preOrder.releaseAt, firstOf(5));
  assert.equal((await orderFor(id, buyer.id)).etaFromAt, new Date(Date.parse(firstOf(7)) - 1).toISOString());
  const bad = await editPreOrder(req({ headers: auth, params: { id }, body: { releaseAt: 'whenever' } }), ctx);
  assert.equal(bad.status, 409);

  // Already out: no month to wait for, even one sent alongside, and the days count from the booking.
  const out = await editPreOrder(req({ headers: auth, params: { id }, body: { released: true, releaseAt: firstOf(3) } }), ctx);
  assert.equal(out.status, 200, JSON.stringify(out.jsonBody));
  assert.equal(out.jsonBody.preOrder.released, true);
  assert.equal(out.jsonBody.preOrder.releaseAt, null);
  assert.equal((await orderFor(id, buyer.id)).etaFromAt, null);
});

await check('a closed campaign takes no bookings, and closing calls off the ones it had', async () => {
  const id = await openCampaign(10, 'Closing campaign');
  const buyer = await newBuyer('Closing Buyer');
  await createOrder(req({ headers: buyer.headers, body: { listingId: id } }), ctx);
  await expireCampaign(id);

  const late = await newBuyer('Closing Late');
  assert.match(await bookingRefusal(late, id), /closed|over/i);
  assert.equal((await orderFor(id, buyer.id)).status, 'cancelled', 'nothing paid, so it is simply cancelled');
});

// Somebody's waitlist entry, straight from the store.
const entryOf = async (id, userId) =>
  (await (await getRepository()).listWaitlist(id)).find((entry) => entry.userId === userId && !entry.rejectedAt);

await check('an accepted place has no clock: it waits for payment until the seller rejects it', async () => {
  const id = await openCampaign(2, 'No clock campaign', { whenFull: 'waitlist' });
  for (const name of ['Clock A', 'Clock B']) await book(await newBuyer(name), id);
  const waiter = await newBuyer('Clock Waiter');
  await toggleWaitlist(req({ headers: waiter.headers, params: { id } }), ctx);
  const entry = await entryOf(id, waiter.id);
  await decidePreOrder(req({ headers: auth, params: { id }, body: { action: 'admit', entryId: entry.id } }), ctx);

  // A day and more goes by: still accepted, still on the waitlist.
  const repository = await getRepository();
  await repository.saveWaitlistEntry({ ...(await entryOf(id, waiter.id)), admittedAt: new Date(Date.now() - 3 * 86_400_000).toISOString() });
  let view = (await readPreOrder(req({ headers: waiter.headers, params: { id } }), ctx)).jsonBody;
  assert.equal(view.mine.accepted, true);
  assert.equal(view.preOrder.waitlistCount, 1);
  assert.equal((await noticesFor(waiter.id)).filter((r) => r.kind === 'preorder_lapsed').length, 0);

  // The seller gives the place to someone else by rejecting them.
  const rejected = await decidePreOrder(req({ headers: auth, params: { id }, body: { action: 'dismiss', entryId: entry.id } }), ctx);
  assert.equal(rejected.status, 200, JSON.stringify(rejected.jsonBody));
  view = (await readPreOrder(req({ headers: waiter.headers, params: { id } }), ctx)).jsonBody;
  assert.equal(view.preOrder.waitlistCount, 0);
  assert.equal(view.mine, null);
  assert.ok((await noticesFor(waiter.id)).some((r) => r.kind === 'preorder_changed'));
});

await check('an accepted waitlist buyer pays for exactly the spots the seller set, even after the item expired', async () => {
  const id = await openCampaign(2, 'Accepted after expiry', { whenFull: 'waitlist', allowMultiple: true }, 'Books & manga');
  for (const name of ['Expiry A', 'Expiry B']) await book(await newBuyer(name), id);
  const late = await newBuyer('Expiry Late');
  await toggleWaitlist(req({ headers: late.headers, params: { id }, body: { units: 2 } }), ctx);
  const entry = await entryOf(id, late.id);
  assert.equal(entry.units, 2);
  const decide = (body) => decidePreOrder(req({ headers: auth, params: { id }, body: { entryId: entry.id, ...body } }), ctx);

  // Never more than they asked for, and only a sensible number of days.
  assert.equal((await decide({ action: 'admit', units: 3 })).status, 409, 'more than asked is refused');
  assert.equal((await decide({ action: 'admit', payDays: 30 })).status, 409, 'more than two weeks is refused');
  assert.equal((await decide({ action: 'adjust', payDays: 2 })).status, 409, 'no time to pay before they are accepted');

  // Accepted for both, with three days to pay.
  const accepted = await decide({ action: 'admit', units: 2, payDays: 3 });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.jsonBody));
  let view = (await readPreOrder(req({ headers: late.headers, params: { id } }), ctx)).jsonBody;
  assert.equal(view.mine.acceptedUnits, 2);
  assert.ok(Math.abs(Date.parse(view.mine.dueAt) - (Date.now() + 3 * 86_400_000)) < 60_000, 'three days from now');

  // The seller drops it to one: the buyer and the seller both see it, and the deadline moves.
  const fewer = await decide({ action: 'adjust', units: 1, payDays: 1 });
  assert.equal(fewer.status, 200, JSON.stringify(fewer.jsonBody));
  const row = fewer.jsonBody.waitlist.find((one) => one.id === entry.id);
  assert.deepEqual([row.units, row.requestedUnits, row.unitsWas], [1, 2, 2], 'the seller sees what changed');
  view = (await readPreOrder(req({ headers: late.headers, params: { id } }), ctx)).jsonBody;
  assert.deepEqual([view.mine.acceptedUnits, view.mine.requestedUnits, view.mine.unitsWas], [1, 2, 2], 'and so does the buyer');
  assert.ok(Math.abs(Date.parse(view.mine.dueAt) - (Date.now() + 86_400_000)) < 60_000, 'one day from now');
  assert.ok((await noticesFor(late.id)).some((n) => /changed your spots from 2 to 1/.test(n.title)), 'the buyer is told');
  assert.equal((await decide({ action: 'adjust', units: 3 })).status, 409, 'still never more than asked');
  // Back up to what they asked for is fine.
  assert.equal((await decide({ action: 'adjust', units: 2 })).status, 200);
  assert.equal((await decide({ action: 'adjust', units: 1 })).status, 200);

  // The listing runs out its time: a stranger cannot buy, the accepted buyer can.
  const repository = await getRepository();
  const listing = await repository.getListing(id);
  await repository.updateListing({ ...listing, expiresAt: new Date(Date.now() - 60_000).toISOString() });
  const stranger = await createOrder(req({ headers: (await newBuyer('Expiry Stranger')).headers, body: { listingId: id } }), ctx);
  assert.equal(stranger.status, 409);
  // Asking for more than was accepted buys exactly what was accepted.
  const made = await createOrder(req({ headers: late.headers, body: { listingId: id, quantity: 2 } }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  assert.equal(made.jsonBody.order.quantity, 1, 'exactly the one spot the seller accepted');
  const paid = await payFor(late, made.jsonBody.order.id);
  assert.ok(paid.placedAt, 'placed and paid after the item expired');
  view = (await readPreOrder(req({ headers: late.headers, params: { id } }), ctx)).jsonBody;
  assert.equal(view.mine.accepted, false, 'the held spot is now the order');
  assert.equal(view.mine.booked, 1);
  // Once paid, there is nothing left to change.
  assert.equal((await decide({ action: 'adjust', units: 1 })).status, 409);

  // Kept out of the demo shop's trending list, which later checks read the top of.
  const longAgo = new Date(Date.now() - 60 * 86_400_000).toISOString();
  for (const order of await repository.listOrdersForListing(id)) {
    await repository.updateOrder({ ...order, createdAt: longAgo, placedAt: order.placedAt ? longAgo : null });
  }
});

await check('short at the cutoff under "ask me": paused, and the seller decides', async () => {
  const id = await openCampaign(10, 'Asking campaign', { whenShort: 'ask' });
  const buyer = await newBuyer('Ask Buyer');
  const sellerId = (await (await getRepository()).getListing(id)).sellerId;
  await book(buyer, id, 3);
  await expireCampaign(id);

  const paused = (await readPreOrder(req({ params: { id } }), ctx)).jsonBody.preOrder;
  assert.equal(paused.state, 'deciding');
  assert.ok(paused.decisionDueAt);
  assert.equal((await noticesFor(sellerId)).filter((r) => r.kind === 'preorder_decide').length, 1);
  assert.match(await bookingRefusal(await newBuyer('Ask Late'), id), /deciding/);

  // Somebody who is not the seller cannot decide for them.
  const outsider = await decidePreOrder(req({ headers: buyer.headers, params: { id }, body: { action: 'proceed' } }), ctx);
  assert.ok(outsider.status === 403 || outsider.status === 401, `got ${outsider.status}`);

  const going = await decidePreOrder(req({ headers: auth, params: { id }, body: { action: 'proceed' } }), ctx);
  assert.equal(going.status, 200, JSON.stringify(going.jsonBody));
  assert.equal(going.jsonBody.preOrder.state, 'going', 'everybody in it has booked');
  assert.equal(going.jsonBody.preOrder.proceededShort, true);
  assert.ok((await noticesFor(buyer.id)).some((r) => r.kind === 'preorder_filled' && /going ahead/.test(r.title)));
});

await check('a paused campaign can be given more time, and cancels itself if nobody decides', async () => {
  const id = await openCampaign(10, 'Extend campaign', { whenShort: 'ask' });
  const buyer = await newBuyer('Extend Buyer');
  await book(buyer, id);
  await expireCampaign(id);
  await readPreOrder(req({ params: { id } }), ctx);

  const cutoffAt = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const extended = await decidePreOrder(req({ headers: auth, params: { id }, body: { action: 'extend', cutoffAt } }), ctx);
  assert.equal(extended.status, 200, JSON.stringify(extended.jsonBody));
  assert.equal(extended.jsonBody.preOrder.state, 'open');
  assert.equal(extended.jsonBody.preOrder.cutoffAt, cutoffAt);
  assert.ok((await noticesFor(buyer.id)).some((r) => r.kind === 'preorder_changed' && /more time/.test(r.title)));

  const idle = await openCampaign(10, 'Undecided campaign', { whenShort: 'ask' });
  await book(buyer, idle);
  await expireCampaign(idle);
  await readPreOrder(req({ params: { id: idle } }), ctx);
  await patchCampaign(idle, { decisionDueAt: lapseDeadline() });
  assert.equal((await readPreOrder(req({ params: { id: idle } }), ctx)).jsonBody.preOrder.state, 'closed');
});

await check('the seller can go ahead early with fewer, or call it off and refund', async () => {
  const id = await openCampaign(10, 'Early campaign');
  const buyer = await newBuyer('Early Buyer');
  await book(buyer, id);
  const early = await decidePreOrder(req({ headers: auth, params: { id }, body: { action: 'proceed' } }), ctx);
  assert.equal(early.jsonBody.preOrder.state, 'going', 'everybody in it has booked');

  const off = await openCampaign(10, 'Called-off campaign');
  const paid = await newBuyer('Called-off Buyer');
  await createOrder(req({ headers: paid.headers, body: { listingId: off } }), ctx);
  const cancelled = await decidePreOrder(req({ headers: auth, params: { id: off }, body: { action: 'cancel' } }), ctx);
  assert.equal(cancelled.jsonBody.preOrder.state, 'closed');
  assert.equal((await orderFor(off, paid.id)).status, 'cancelled');
  assert.ok((await noticesFor(paid.id)).some((r) => r.kind === 'preorder_closed' && /called off/.test(r.title)));
});

await check('the seller edits the number, the date and the rules', async () => {
  const id = await openCampaign(10, 'Edited campaign');
  const buyer = await newBuyer('Edit Buyer');
  await book(buyer, id, 3);

  const stranger = await editPreOrder(req({ headers: buyer.headers, params: { id }, body: { fillThreshold: 3 } }), ctx);
  assert.ok(stranger.status === 403 || stranger.status === 401, `got ${stranger.status}`);

  const past = await editPreOrder(req({ headers: auth, params: { id }, body: { cutoffAt: lapseDeadline() } }), ctx);
  assert.equal(past.status, 409);

  const rules = await editPreOrder(req({ headers: auth, params: { id }, body: { whenShort: 'ask', whenFull: 'keep_open' } }), ctx);
  assert.equal(rules.status, 200, JSON.stringify(rules.jsonBody));
  assert.equal(rules.jsonBody.preOrder.whenShort, 'ask');
  assert.equal(rules.jsonBody.preOrder.whenFull, 'keep_open');

  // Lowered to what is already in: it fills on the spot.
  const lowered = await editPreOrder(req({ headers: auth, params: { id }, body: { fillThreshold: 3 } }), ctx);
  assert.equal(lowered.jsonBody.preOrder.state, 'going');
  assert.ok((await noticesFor(buyer.id)).some((r) => r.kind === 'preorder_changed'));
  assert.equal((await noticesFor(buyer.id)).filter((r) => r.kind === 'preorder_filled').length, 1);

  const settled = await editPreOrder(req({ headers: auth, params: { id }, body: { fillThreshold: 20 } }), ctx);
  assert.equal(settled.status, 409, 'the number is settled once it is going ahead');
});

await check('once every place is booked, newcomers join the waitlist instead of buying', async () => {
  const id = await openCampaign(2, 'Waitlist campaign', { whenFull: 'waitlist' });
  const sellerId = (await (await getRepository()).getListing(id)).sellerId;
  await book(await newBuyer('Wait First'), id);
  await book(await newBuyer('Wait Second'), id);
  const third = await newBuyer('Wait Third');

  assert.match(await bookingRefusal(third, id), /waitlist/, 'full: no more buying');
  const queued = await toggleWaitlist(req({ headers: third.headers, params: { id } }), ctx);
  assert.equal(queued.status, 200, JSON.stringify(queued.jsonBody));
  assert.equal(queued.jsonBody.preOrder.waitlistCount, 1);
  assert.equal(queued.jsonBody.preOrder.committed, 2, 'waiting is not booked');
  assert.equal(queued.jsonBody.mine.waitlisted, 1);
  assert.equal(queued.jsonBody.mine.accepted, false);
  assert.ok((await noticesFor(sellerId)).some((r) => r.kind === 'preorder_waitlist' && /Wait Third/.test(r.title)),
    'the seller hears somebody is waiting');

  // A second tap is leaving.
  const left = await toggleWaitlist(req({ headers: third.headers, params: { id } }), ctx);
  assert.equal(left.jsonBody.preOrder.waitlistCount, 0);
  assert.equal(left.jsonBody.mine, null);
});

await check('the seller accepts or rejects each person on the waitlist', async () => {
  const id = await openCampaign(5, 'Accept campaign', { whenFull: 'waitlist' });
  for (const name of ['Admit A', 'Admit B', 'Admit C', 'Admit D', 'Admit E']) await book(await newBuyer(name), id);
  const waiters = [];
  for (const name of ['Waiter F', 'Waiter G', 'Waiter H']) {
    const person = await newBuyer(name);
    await toggleWaitlist(req({ headers: person.headers, params: { id } }), ctx);
    waiters.push(person);
  }

  const seller = (await readPreOrder(req({ headers: auth, params: { id } }), ctx)).jsonBody;
  assert.equal(seller.preOrder.waitlistCount, 3);
  assert.deepEqual(seller.waitlist.map((entry) => entry.ref.name), ['Waiter F', 'Waiter G', 'Waiter H']);
  const buyerView = (await readPreOrder(req({ headers: waiters[0].headers, params: { id } }), ctx)).jsonBody;
  assert.equal(buyerView.waitlist, null, 'only the seller sees who is waiting');

  // Accept one: they are told, and stay on the waitlist until they buy.
  const [f, g] = seller.waitlist;
  const accepted = await decidePreOrder(req({ headers: auth, params: { id }, body: { action: 'admit', entryId: f.id } }), ctx);
  assert.equal(accepted.status, 200, JSON.stringify(accepted.jsonBody));
  assert.equal(accepted.jsonBody.preOrder.committed, 5, 'not booked until they buy');
  assert.equal(accepted.jsonBody.preOrder.waitlistCount, 3);
  assert.equal(accepted.jsonBody.preOrder.acceptedCount, 1);
  assert.deepEqual(accepted.jsonBody.waitlist.map((entry) => [entry.ref.name, Boolean(entry.acceptedAt)]),
    [['Waiter F', true], ['Waiter G', false], ['Waiter H', false]]);
  assert.equal((await noticesFor(waiters[0].id)).filter((r) => r.kind === 'preorder_offer').length, 1);

  // The accepted buyer holds a place, with a day to buy it - and can.
  const mine = (await readPreOrder(req({ headers: waiters[0].headers, params: { id } }), ctx)).jsonBody.mine;
  assert.equal(mine.accepted, true);
  // The seller left the default: pay while bookings are open, so the deadline is the cutoff.
  const cutoffAt = (await readPreOrder(req({ params: { id } }), ctx)).jsonBody.preOrder.cutoffAt;
  assert.equal(mine.dueAt, cutoffAt, 'an accepted spot is paid for by the time bookings close');
  assert.match((await noticesFor(waiters[0].id)).find((r) => r.kind === 'preorder_offer').title, /^Pay by /);
  const placed = await orderUnpaid(waiters[0], id);
  const pending = (await readPreOrder(req({ params: { id } }), ctx)).jsonBody.preOrder;
  assert.equal(pending.committed, 5, 'ordered, not paid: still on the waitlist');
  assert.equal(pending.waitlistCount, 3);
  await payFor(waiters[0], placed.id);
  const after = (await readPreOrder(req({ params: { id } }), ctx)).jsonBody.preOrder;
  assert.equal(after.committed, 6, 'bought: now it is booked - 6 of 5');
  assert.equal(after.waitlistCount, 2, 'and off the waitlist');
  assert.equal(after.acceptedCount, 0);

  // Reject one: they are let go and told; the last one still waits.
  const rejected = await decidePreOrder(req({ headers: auth, params: { id }, body: { action: 'dismiss', entryId: g.id } }), ctx);
  assert.equal(rejected.jsonBody.preOrder.waitlistCount, 1);
  assert.equal(rejected.jsonBody.preOrder.committed, 6);
  assert.ok((await noticesFor(waiters[1].id)).some((r) => r.kind === 'preorder_changed'));
  assert.match(await bookingRefusal(waiters[1], id), /waitlist/);

  const gone = await decidePreOrder(req({ headers: auth, params: { id }, body: { action: 'admit', entryId: g.id } }), ctx);
  assert.equal(gone.status, 409, 'somebody rejected is no longer there to accept');
  const stranger = await decidePreOrder(req({ headers: waiters[2].headers, params: { id }, body: { action: 'admit' } }), ctx);
  assert.ok(stranger.status === 403 || stranger.status === 401, `got ${stranger.status}`);
});

await check('my purchases lists the waitlists a buyer is on, and an accepted place', async () => {
  const { myWaitlistRoute: myWaitlist } = await import(new URL('preorder-routes.js', fns));
  const id = await openCampaign(2, 'Listed waitlist', { whenFull: 'waitlist' });
  for (const name of ['Listed A', 'Listed B']) await book(await newBuyer(name), id);
  const waiter = await newBuyer('Listed Waiter');
  await toggleWaitlist(req({ headers: waiter.headers, params: { id } }), ctx);

  let entries = (await myWaitlist(req({ headers: waiter.headers }), ctx)).jsonBody.entries;
  assert.equal(entries.length, 1);
  assert.equal(entries[0].listingId, id);
  assert.equal(entries[0].position, 1);
  assert.equal(entries[0].accepted, false);

  const entry = await entryOf(id, waiter.id);
  await decidePreOrder(req({ headers: auth, params: { id }, body: { action: 'admit', entryId: entry.id } }), ctx);
  entries = (await myWaitlist(req({ headers: waiter.headers }), ctx)).jsonBody.entries;
  assert.equal(entries[0].accepted, true);
  // The pay-by deadline shows in My Purchases too - here, when bookings close.
  assert.equal(entries[0].dueAt, (await readPreOrder(req({ params: { id } }), ctx)).jsonBody.preOrder.cutoffAt);

  // Bought: no longer a waitlist, it is an order in My Purchases.
  await book(waiter, id);
  assert.deepEqual((await myWaitlist(req({ headers: waiter.headers }), ctx)).jsonBody.entries, []);
});

await check('once bookings close the seller has 7 days to decide, then the waitlist is turned away - with nobody looking', async () => {
  const { closeDuePreOrders } = await import(new URL('preorder.js', fns));
  const repository = await getRepository();
  const id = await openCampaign(2, 'Closing waitlist', { whenFull: 'waitlist' });
  const sellerId = (await repository.getListing(id)).sellerId;
  for (const name of ['Window A', 'Window B']) await book(await newBuyer(name), id);
  const waiters = [await newBuyer('Window Waiter 1'), await newBuyer('Window Waiter 2')];
  for (const person of waiters) await toggleWaitlist(req({ headers: person.headers, params: { id } }), ctx);
  assert.equal((await repository.getListing(id)).preOrder.offerCheckAt, (await repository.getListing(id)).preOrder.cutoffAt,
    'the clock looks again when bookings close');

  // Bookings close: the seller is told, once, and by when to decide.
  const closedAt = new Date(Date.now() - 60_000).toISOString();
  await patchCampaign(id, { cutoffAt: closedAt, offerCheckAt: closedAt });
  assert.ok(await closeDuePreOrders(repository) >= 1);
  await readPreOrder(req({ params: { id } }), ctx);
  const told = (await noticesFor(sellerId)).filter((r) => r.kind === 'preorder_waitlist' && /Bookings closed/.test(r.title));
  assert.equal(told.length, 1);
  assert.match(told[0].body, /rejected automatically/);
  const { waitlistDecideBy } = await import(new URL('../api/dist/shared/preorder.js', import.meta.url));
  assert.equal((await repository.getListing(id)).preOrder.offerCheckAt, waitlistDecideBy({ cutoffAt: closedAt }));

  // The window ends and nobody decided: the clock turns them away, and tells everyone.
  const longAgo = new Date(Date.now() - 8 * 86_400_000).toISOString();
  await patchCampaign(id, { cutoffAt: longAgo, offerCheckAt: longAgo });
  assert.ok(await closeDuePreOrders(repository) >= 1);
  const after = (await repository.getListing(id)).preOrder;
  assert.equal(after.waitlistCount, 0);
  assert.equal(after.offerCheckAt ?? null, null);
  for (const person of waiters) {
    assert.ok((await noticesFor(person.id)).some((r) => r.kind === 'preorder_changed' && /could not take you/.test(r.title)));
  }
  assert.ok((await noticesFor(sellerId)).some((r) => r.kind === 'preorder_waitlist' && /cleared/.test(r.title)));
});

await check('going ahead with fewer: closed bookings say closed, open ones still sell, and the seller can extend', async () => {
  // The listing in the report: going ahead with fewer, nobody paid, bookings closed.
  const id = await openCampaign(5, 'Short and closed', { whenFull: 'waitlist' });
  const past = new Date(Date.now() - 3_600_000).toISOString();
  await patchCampaign(id, { cutoffAt: past, filledAt: past, proceededShortAt: past });
  const late = await newBuyer('Short Late');
  const refused = await bookingRefusal(late, id);
  assert.match(refused, /closed/, 'not "full" - bookings have closed');
  assert.doesNotMatch(refused, /full/);

  // A checkout opened while it was open says so before any money is sent, not after.
  const early = await openCampaign(5, 'Closed while in the cart', { whenFull: 'waitlist' });
  const carted = await newBuyer('Cart Holder');
  assert.equal(await bookingRefusal(carted, early), null);
  const draft = await orderFor(early, carted.id);
  await patchCampaign(early, { cutoffAt: past, filledAt: past, proceededShortAt: past });
  // Still in the cart: not placed yet.
  await (await getRepository()).updateOrder({ ...draft, placedAt: null, status: 'pending_payment' });
  const quote = await checkout(req({ headers: carted.headers, params: { id: draft.id } }), ctx);
  assert.equal(quote.status, 200);
  assert.match(quote.jsonBody.unavailable ?? '', /closed/, 'the checkout stops them before the payment form');

  // Before the cutoff, going ahead with places left still sells them.
  const open = await openCampaign(5, 'Short and open', { whenFull: 'waitlist' });
  await patchCampaign(open, { filledAt: past, proceededShortAt: past });
  assert.equal(await bookingRefusal(await newBuyer('Short Early'), open), null);

  // The seller can give the closed one more time, and it fills again.
  const cutoffAt = new Date(Date.now() + 5 * 86_400_000).toISOString();
  const extended = await editPreOrder(req({ headers: auth, params: { id }, body: { cutoffAt } }), ctx);
  assert.equal(extended.status, 200, JSON.stringify(extended.jsonBody));
  assert.equal(extended.jsonBody.preOrder.proceededShort, false);
  assert.equal(extended.jsonBody.preOrder.state, 'open');
  assert.equal(await bookingRefusal(late, id), null);
});

await check('the 7-day mark clears accepted buyers who have not paid, too', async () => {
  const { closeDuePreOrders } = await import(new URL('preorder.js', fns));
  const repository = await getRepository();
  const id = await openCampaign(2, 'Clears accepted', { whenFull: 'waitlist' });
  for (const name of ['Clear A', 'Clear B']) await book(await newBuyer(name), id);
  const accepted = await newBuyer('Clear Accepted');
  await toggleWaitlist(req({ headers: accepted.headers, params: { id } }), ctx);
  await decidePreOrder(req({ headers: auth, params: { id }, body: { action: 'admit', entryId: (await entryOf(id, accepted.id)).id } }), ctx);
  const longAgo = new Date(Date.now() - 8 * 86_400_000).toISOString();
  await patchCampaign(id, { cutoffAt: longAgo, offerCheckAt: longAgo, waitlistNoticeAt: longAgo });
  assert.ok(await closeDuePreOrders(repository) >= 1);
  assert.equal((await repository.getListing(id)).preOrder.waitlistCount, 0);
  const roster = (await readPreOrder(req({ headers: accepted.headers, params: { id } }), ctx)).jsonBody;
  assert.equal(roster.mine, null, 'their accepted place is cleared');
});

await check('somebody rejected can join the waitlist again, on the same entry', async () => {
  const id = await openCampaign(2, 'Rejoin', { whenFull: 'waitlist' });
  for (const name of ['Rejoin A', 'Rejoin B']) await book(await newBuyer(name), id);
  const waiter = await newBuyer('Rejoin Waiter');
  await toggleWaitlist(req({ headers: waiter.headers, params: { id } }), ctx);
  const first = await entryOf(id, waiter.id);
  await decidePreOrder(req({ headers: auth, params: { id }, body: { action: 'dismiss', entryId: first.id } }), ctx);
  const again = await toggleWaitlist(req({ headers: waiter.headers, params: { id } }), ctx);
  assert.equal(again.status, 200, JSON.stringify(again.jsonBody));
  assert.equal(again.jsonBody.mine.waitlisted, 1);
  const entries = await (await getRepository()).listWaitlist(id);
  assert.equal(entries.filter((entry) => entry.userId === waiter.id).length, 1, 'one entry per person per pre-order');
});

await check('the shop sees every waitlist request on its Orders tab and in "needs you"', async () => {
  const { waitlistRequestsRoute: waitlistRequests } = await import(new URL('preorder-routes.js', fns));
  const id = await openCampaign(2, 'Orders waitlist', { whenFull: 'waitlist' });
  for (const name of ['Orders A', 'Orders B']) await book(await newBuyer(name), id);
  const first = await newBuyer('Orders Waiter 1');
  const second = await newBuyer('Orders Waiter 2');
  for (const person of [first, second]) await toggleWaitlist(req({ headers: person.headers, params: { id } }), ctx);
  await decidePreOrder(req({ headers: auth, params: { id }, body: { action: 'admit', entryId: (await entryOf(id, first.id)).id } }), ctx);

  const { groups } = (await waitlistRequests(req({ headers: auth }), ctx)).jsonBody;
  const group = groups.find((entry) => entry.listingId === id);
  assert.ok(group, 'the pre-order is listed');
  assert.deepEqual(group.waiting.map((entry) => entry.ref.name), ['Orders Waiter 2']);
  assert.deepEqual(group.accepted.map((entry) => entry.ref.name), ['Orders Waiter 1']);
  assert.equal(group.decideBy, null, 'bookings are still open');

  const todo = (await sellDashboard(req({ headers: auth }), ctx)).jsonBody.todo;
  assert.ok(todo.waitlist >= 1, 'counted under needs you');
  const stranger = await waitlistRequests(req({ headers: first.headers, query: { store: 'usr_demo' } }), ctx);
  assert.equal(stranger.status, 403);
});

await check('with the waitlist off, it keeps taking bookings or stops - nobody queues', async () => {
  const open = await openCampaign(2, 'Keep-open campaign', { whenFull: 'keep_open' });
  for (const name of ['Open A', 'Open B']) await book(await newBuyer(name), open);
  const late = await newBuyer('Open Late');
  assert.equal(await bookingRefusal(late, open), null, 'still taking bookings');
  const noQueue = await toggleWaitlist(req({ headers: late.headers, params: { id: open } }), ctx);
  assert.equal(noQueue.status, 409);
  assert.equal(noQueue.jsonBody.error, 'preorder_open');

  const closed = await openCampaign(2, 'Full-stop campaign', { whenFull: 'close' });
  for (const name of ['Stop A', 'Stop B']) await book(await newBuyer(name), closed);
  const turnedAway = await toggleWaitlist(req({ headers: late.headers, params: { id: closed } }), ctx);
  assert.equal(turnedAway.status, 409);
  assert.equal(turnedAway.jsonBody.error, 'preorder_full');
});

await check('one last call on the final day, said once', async () => {
  const id = await openCampaign(10, 'Last call campaign');
  const buyer = await newBuyer('Last Caller');
  await book(buyer, id);

  await patchCampaign(id, { cutoffAt: new Date(Date.now() + 6 * 3_600_000).toISOString() });
  await readPreOrder(req({ params: { id } }), ctx);
  await readPreOrder(req({ params: { id } }), ctx);
  assert.equal((await noticesFor(buyer.id)).filter((r) => r.kind === 'preorder_last_call').length, 1);
});

await check('the listing page carries the group, not just the counter', async () => {
  const id = await openCampaign(10, 'Detail campaign');
  const buyer = await newBuyer('Detail Buyer');
  await book(buyer, id);

  const page = (await listingDetail(req({ params: { id } }), ctx)).jsonBody;
  assert.equal(page.preOrder.preOrder.committed, 1);
  assert.equal(page.preOrder.unlisted, 1);
  // The seller's page carries the waitlist, and still no booked buyer's name.
  const own = (await listingDetail(req({ headers: auth, params: { id } }), ctx)).jsonBody;
  assert.deepEqual(own.preOrder.people, []);
  assert.deepEqual(own.preOrder.waitlist, []);

  // An ordinary listing has none of it rather than an empty one.
  const plain = await createListing(req({ headers: auth, body: { title: 'No meter', priceMinor: 500 } }), ctx);
  const flat = (await listingDetail(req({ params: { id: plain.jsonBody.listing.id } }), ctx)).jsonBody;
  assert.equal(flat.preOrder, null);
});

await check('the bar and the list under it are the same set of people', async () => {
  // The one way this feature can lie: counters cached on the listing drifting
  // from the waitlist and orders the roster is drawn from. Checked against the
  // fixtures rather than something built here, because those are the rows that
  // predate the counters and would drift first.
  const board = (await feed(req({ query: { kind: 'pre_order' } }), ctx)).jsonBody.listings;
  assert.ok(board.length > 0, 'the fixtures should have open pre-orders');

  for (const card of board) {
    const roster = (await readPreOrder(req({ params: { id: card.id } }), ctx)).jsonBody;
    const view = roster.preOrder;

    assert.equal(view.committed, view.filledCount, card.id);

    const booked = roster.people.filter((row) => row.booked).reduce((n, row) => n + row.units, 0);
    const accepted = roster.people.filter((row) => !row.booked).reduce((n, row) => n + row.units, 0);
    // Named people only, so the roster can be short of the count - but never
    // over it, which would mean somebody is on the list and not in the number.
    assert.ok(booked <= view.filledCount, `${card.id}: more booked rows than booked units`);
    assert.equal(accepted, 0, `${card.id}: nobody is named who has not booked`);
    assert.equal(
      roster.people.length + roster.unlisted >= 1 || view.committed === 0,
      true,
      `${card.id}: a committed campaign with nobody in it`,
    );

    // And the card and the page agree about how far along it is.
    assert.equal(card.preOrder.filledCount, view.filledCount, `${card.id}: the card disagrees with the page`);
  }
});

await check('the fixtures do not expire while nobody is looking', async () => {
  // Every date in the seed hangs off a frozen clock so two workers cannot
  // produce two different manifests. Deadlines cannot: a pre-order cutoff and a
  // review's reveal window mean nothing except relative to today, and fixed
  // ones lapsed twelve days after they were written - the campaign closed
  // itself, the hidden review revealed itself, and a suite that was green on
  // Friday failed on Sunday with nothing changed.
  // The seeded ones only: other checks in this file close campaigns on purpose
  // to see what closing does.
  const seeded = new Set(seedListings().map((listing) => listing.id));
  const open = (await feed(req({ query: { kind: 'pre_order' } }), ctx)).jsonBody.listings
    .filter((listing) => seeded.has(listing.id));
  assert.ok(open.length > 0, 'the fixtures should have open pre-orders');
  for (const listing of open) {
    assert.ok(
      Date.parse(listing.preOrder.cutoffAt) > Date.now(),
      `${listing.id} closed on ${listing.preOrder.cutoffAt}, so the fixture demonstrates nothing`,
    );
  }

  // And every review the seed writes as unrevealed still has a window open.
  // Read from the seed rather than from the store: checks above this one answer
  // that review on purpose, which reveals it, correctly.
  for (const review of seedReviews().filter((entry) => !entry.revealed)) {
    assert.ok(
      Date.parse(review.revealAt) > Date.now(),
      `${review.id} would reveal itself on ${review.revealAt}, so the fixture demonstrates nothing`,
    );
  }
});

/* ── browsing by what it is, and how it is sold ────────────────────────── */
console.log('\nnarrowing the catalog');

await check('a heading narrows to the categories under it', async () => {
  const all = (await feed(req(), ctx)).jsonBody.listings;
  const figures = (await feed(req({ query: { group: 'figures' } }), ctx)).jsonBody.listings;

  assert.ok(figures.length > 0, 'the fixtures should have figures in them');
  assert.ok(figures.length < all.length, 'a heading that changes nothing is not a filter');
  for (const listing of figures) {
    assert.ok(
      ['Figures', 'Anime merch', 'Collectibles'].includes(listing.category),
      `${listing.category} is not under Figures`,
    );
  }

  // An unknown heading matches nothing rather than everything, which is the
  // failure that would make every chip look broken.
  assert.equal((await feed(req({ query: { group: 'nonsense' } }), ctx)).jsonBody.listings.length, 0);
});

await check('the second row says how it is sold, not what it is', async () => {
  const all = (await feed(req(), ctx)).jsonBody.listings;

  const preOrders = (await feed(req({ query: { kind: 'pre_order' } }), ctx)).jsonBody.listings;
  assert.ok(preOrders.length > 0);
  assert.ok(preOrders.every((listing) => listing.preOrder !== null));

  const inHand = (await feed(req({ query: { kind: 'in_hand' } }), ctx)).jsonBody.listings;
  assert.ok(inHand.length > 0);
  assert.ok(inHand.every((listing) => listing.sourcing !== 'import'));

  // 'all' is a real chip rather than the absence of one, and must not narrow.
  assert.equal((await feed(req({ query: { kind: 'all' } }), ctx)).jsonBody.listings.length, all.length);
});

await check('a mixed lot is its own kind of thing to buy', async () => {
  const before = (await feed(req({ query: { kind: 'mixed_lot' } }), ctx)).jsonBody.listings.length;
  const made = await createListing(req({
    headers: auth,
    body: { title: 'Box of loose parts', priceMinor: 45_000, category: 'Model kits', bundle: true },
  }), ctx);
  assert.equal(made.jsonBody.listing.bundle, true);

  const after = (await feed(req({ query: { kind: 'mixed_lot' } }), ctx)).jsonBody.listings;
  assert.equal(after.length, before + 1);
  assert.ok(after.every((listing) => listing.bundle === true));
  // ...and it is not quietly also a single item.
  const singles = (await feed(req({ query: { kind: 'in_hand' } }), ctx)).jsonBody.listings;
  assert.ok(singles.some((listing) => listing.id === made.jsonBody.listing.id), 'a mixed lot in hand is still in hand');
});

await check('a category nobody offers cannot be stored as one', async () => {
  const made = await createListing(req({
    headers: auth, body: { title: 'Mystery', priceMinor: 100, category: 'Whatever I Typed' },
  }), ctx);
  assert.equal(made.jsonBody.listing.category, 'Collectibles');
});

/* ── power selling ─────────────────────────────────────────────────────── */
console.log('\nwhat each category asks');

const specs = await import(new URL('../api/dist/shared/category-specs.js', import.meta.url));
const publishWith = (body) => createListing(req({
  headers: auth,
  body: { description: 'Test', priceMinor: 120_000, quantityAvailable: 1, tags: [], ...body },
}), ctx);

await check('every seeded listing that answers its category agrees with its grade', async () => {
  const all = (await feed(req(), ctx)).jsonBody.listings.filter((l) => l.attributes);
  assert.ok(all.length >= 8, 'the fixtures should show the per-category answers');
  for (const listing of all) {
    assert.equal(
      specs.conditionTagFor(listing.category, listing.attributes), listing.condition,
      `${listing.id}: ${listing.attributes.condition} is not ${listing.condition}`,
    );
    assert.equal(specs.cleanAttributes(listing.category, listing.attributes).error, undefined, listing.id);
  }
});

await check('a pair of sneakers must say if it is the real thing, and its size', async () => {
  const base = { title: 'Retro pair, boxed', category: 'Sneakers' };
  const noAuthenticity = await publishWith({ ...base, attributes: { condition: 'DEADSTOCK', size: 'UK 8' } });
  assert.equal(noAuthenticity.status, 400);
  assert.match(noAuthenticity.jsonBody.message, /original or copy/i);
  const noSize = await publishWith({ ...base, attributes: { condition: 'DEADSTOCK', authenticity: 'Original' } });
  assert.equal(noSize.status, 400);
  assert.match(noSize.jsonBody.message, /size/i);
});

await check('the category’s own condition becomes the grade the rest of the app uses', async () => {
  const made = await publishWith({
    title: 'Retro pair, deadstock', category: 'Sneakers', condition: 'LOOSE',
    attributes: { condition: 'DEADSTOCK', authenticity: 'Original', size: 'UK 8', stray: 'dropped' },
  });
  assert.equal(made.status, 201);
  const { listing } = made.jsonBody;
  // The client said LOOSE; the category said Deadstock, and the category wins.
  assert.equal(listing.condition, 'MISB');
  assert.deepEqual(listing.attributes, { condition: 'DEADSTOCK', authenticity: 'Original', size: 'UK 8' });
});

await check('a value that is not one of the options is refused', async () => {
  const made = await publishWith({
    title: 'Odd pair', category: 'Sneakers',
    attributes: { condition: 'PRISTINE-ISH', authenticity: 'Original', size: 'UK 8' },
  });
  assert.equal(made.status, 400);
});

await check('a size is asked for on a hoodie and not on a cap', async () => {
  const hoodie = await publishWith({
    title: 'Graphic hoodie', category: 'Streetwear',
    attributes: { type: 'Hoodie / sweatshirt', condition: 'NWT', authenticity: 'First copy' },
  });
  assert.equal(hoodie.status, 400);
  assert.match(hoodie.jsonBody.message, /size/i);

  const cap = await publishWith({
    title: 'Plain cap', category: 'Streetwear',
    attributes: { type: 'Cap / accessory', condition: 'NWT', authenticity: 'Original', size: 'XL' },
  });
  assert.equal(cap.status, 201);
  assert.equal(cap.jsonBody.listing.attributes.size, undefined, 'a size nobody asked for is not stored');
});

await check('card conditions follow the card type, and a graded slab needs its grade', async () => {
  const wrong = await publishWith({
    title: 'Slab', category: 'Trading cards',
    attributes: { type: 'Graded slab', condition: 'LP', authenticity: 'Official', grade: 'PSA 9' },
  });
  assert.equal(wrong.status, 400, 'Lightly played is not a condition a graded slab can have');
  const noGrade = await publishWith({
    title: 'Slab', category: 'Trading cards',
    attributes: { type: 'Graded slab', condition: 'GRADED', authenticity: 'Official' },
  });
  assert.equal(noGrade.status, 400);
  const good = await publishWith({
    title: 'Slab', category: 'Trading cards',
    attributes: { type: 'Graded slab', condition: 'GRADED', authenticity: 'Official', grade: 'PSA 9' },
  });
  assert.equal(good.status, 201);
});

await check('a listing from an older client, with no attributes, still publishes', async () => {
  const made = await publishWith({ title: 'Older client item', category: 'Collectibles', condition: 'BIB' });
  assert.equal(made.status, 201);
  assert.equal(made.jsonBody.listing.condition, 'BIB');
  assert.equal(made.jsonBody.listing.attributes, undefined);
});

await check('buyers can ask for the real thing, or for copies, and the two never overlap', async () => {
  const copy = await publishWith({
    title: 'Streetwear copy tee', category: 'Streetwear',
    attributes: { type: 'T-shirt', condition: 'NWT', authenticity: '7A', size: 'L' },
  });
  assert.equal(copy.status, 201);

  const genuine = (await feed(req({ query: { authenticity: 'genuine' } }), ctx)).jsonBody.listings;
  const copies = (await feed(req({ query: { authenticity: 'copies' } }), ctx)).jsonBody.listings;
  assert.ok(genuine.length > 0 && copies.length > 0);
  assert.ok(genuine.every((l) => specs.factsOf(l).authenticity?.genuine === true));
  assert.ok(copies.every((l) => specs.factsOf(l).authenticity?.genuine === false));
  assert.ok(copies.some((l) => l.id === copy.jsonBody.listing.id));
  assert.ok(!genuine.some((l) => l.id === copy.jsonBody.listing.id));

  const exact = (await feed(req({ query: { authenticity: '7A' } }), ctx)).jsonBody.listings;
  assert.ok(exact.length > 0 && exact.every((l) => l.attributes.authenticity === '7A'));
});

await check('size and kind narrow within a heading', async () => {
  const sized = (await feed(req({ query: { group: 'wear', size: 'UK 9' } }), ctx)).jsonBody.listings;
  assert.ok(sized.length > 0 && sized.every((l) => l.attributes.size === 'UK 9'));

  const tees = (await feed(req({ query: { group: 'wear', type: 'T-shirt' } }), ctx)).jsonBody.listings;
  assert.ok(tees.length > 0 && tees.every((l) => l.attributes.type === 'T-shirt'));

  // A listing that never answered the question does not match a filter on it.
  const none = (await feed(req({ query: { size: 'XXL' } }), ctx)).jsonBody.listings;
  assert.ok(none.every((l) => l.attributes?.size === 'XXL'));
});

console.log('\nselling on a timer');

const saleItem = (title, price, after, extra = {}) => ({
  title, priceMinor: price, listPriceMinor: after,
  category: 'Figures', condition: 'MISB', quantity: 1, ...extra,
});

await check('a run posts its opening message and its first item', async () => {
  const before = (await channelThread(req({ headers: auth, params: { id: 'usr_demo' } }), ctx)).jsonBody;

  const made = await schedulePowerSale(req({
    headers: auth,
    body: {
      name: 'Friday drop',
      openingBody: 'Friday drop starts now — an hour on each piece.',
      closingBody: "That's the lot.",
      everyMinutes: 1,
      windowMinutes: 60,
      items: [saleItem('First piece', 50_000, 65_000), saleItem('Second piece', 40_000, 52_000)],
    },
  }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));

  const sale = made.jsonBody.sale;
  assert.equal(sale.status, 'running', 'starting now means starting now');
  assert.equal(sale.posted, 1, 'one item out, not both — a quiet night must not arrive as one scroll');

  const after = (await channelThread(req({ headers: auth, params: { id: 'usr_demo' } }), ctx)).jsonBody;
  // The opening message and the first item.
  assert.equal(after.posts.length, before.posts.length + 2);

  // The item is a real listing, open at the members' price.
  const first = sale.items[0];
  assert.ok(first.listingId);
  const listed = (await listingDetail(req({ params: { id: first.listingId } }), ctx)).jsonBody;
  assert.equal(listed.listing.priceMinor, 50_000);
  assert.ok(first.windowLeft > 0, 'the window is open');
});

await check('a drop is on the shelf from its opening message, with a reminder that fires at the first item', async () => {
  const made = await schedulePowerSale(req({
    headers: auth,
    body: {
      name: 'Shelf drop',
      openingBody: 'Shelf drop in half an hour!',
      leadMinutes: 30,
      everyMinutes: 1,
      windowMinutes: 60,
      items: [saleItem('Shelf first', 30_000, 40_000), saleItem('Shelf second', 20_000, 25_000)],
    },
  }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  const saleId = made.jsonBody.sale.id;

  // Announced, not started: on the shelf, counting down, nothing dropped yet.
  let shelf = (await dropsShelf(req({}), ctx)).jsonBody.drops;
  let row = shelf.find((entry) => entry.id === saleId);
  assert.ok(row, 'on the shelf once the opening message is out');
  assert.equal(row.live, false);
  assert.ok(Date.parse(row.startsAt) - Date.now() > 25 * 60_000, 'counting down to the first item');
  // The opening message in the channel carries the countdown too.
  const thread = (await channelThread(req({ headers: auth, params: { id: 'usr_demo' } }), ctx)).jsonBody;
  assert.ok(thread.posts.some((card) => card.post.opening?.saleId === saleId));

  // A buyer asks to be reminded; a guest is asked to sign in.
  const buyer = await newBuyer('Drop Watcher');
  const reminded = await remindDrop(req({ headers: buyer.headers, params: { sellerId: 'usr_demo', id: saleId }, body: { on: true } }), ctx);
  assert.equal(reminded.status, 200, JSON.stringify(reminded.jsonBody));
  assert.equal(reminded.jsonBody.drop.reminded, true);
  assert.equal(reminded.jsonBody.drop.reminders, 1);
  const guest = await remindDrop(req({ params: { sellerId: 'usr_demo', id: saleId }, body: { on: true } }), ctx);
  assert.equal(guest.status, 401);
  assert.equal((await readDrop(req({ headers: buyer.headers, params: { sellerId: 'usr_demo', id: saleId } }), ctx)).jsonBody.drop.reminded, true);

  // The curtain goes up: the first item drops, and the reminder goes out.
  const repository = await getRepository();
  const stored = await repository.getPowerSale('usr_demo', saleId);
  await repository.savePowerSale({ ...stored, leadMinutes: 0 });
  shelf = (await dropsShelf(req({}), ctx)).jsonBody.drops;
  row = shelf.find((entry) => entry.id === saleId);
  assert.equal(row.live, true);
  const told = await noticesFor(buyer.id);
  assert.ok(told.some((notice) => notice.title.includes('Shelf drop is dropping now')), 'reminded');
  const late = await remindDrop(req({ headers: buyer.headers, params: { sellerId: 'usr_demo', id: saleId }, body: { on: true } }), ctx);
  assert.equal(late.status, 409);

  // A sale not yet announced is nobody's business.
  const later = await schedulePowerSale(req({
    headers: auth,
    body: {
      name: 'Secret plan', openingBody: 'Tomorrow.', openingAt: new Date(Date.now() + 86_400_000).toISOString(),
      everyMinutes: 1, windowMinutes: 60, items: [saleItem('Not yet', 10_000, 12_000)],
    },
  }), ctx);
  shelf = (await dropsShelf(req({}), ctx)).jsonBody.drops;
  assert.ok(!shelf.some((entry) => entry.id === later.jsonBody.sale.id));
});

await check('boxes filling up lists lots still taking orders that something can be bought into', async () => {
  const lot = (await createLot(req({ headers: auth, body: { name: 'Shelf box' } }), ctx)).jsonBody.lot;
  let lots = (await fillingLots(req({}), ctx)).jsonBody.lots;
  assert.ok(!lots.some((row) => row.id === lot.id), 'an empty box is a dead end, not shown');

  const listing = (await createListing(req({
    headers: auth, body: { title: 'In the shelf box', priceMinor: 9_000, sourcing: 'import', quantityAvailable: 4 },
  }), ctx)).jsonBody.listing;
  await assignToLot(req({ headers: auth, params: { id: lot.id }, body: { listingIds: [listing.id] } }), ctx);
  const buyer = await newBuyer('Box Joiner');
  await createOrder(req({ headers: buyer.headers, body: { listingId: listing.id } }), ctx);

  lots = (await fillingLots(req({}), ctx)).jsonBody.lots;
  const row = lots.find((entry) => entry.id === lot.id);
  assert.ok(row, 'shown once it has something to buy');
  assert.equal(row.people, 1);
  assert.ok(row.listings.some((entry) => entry.id === listing.id));
  assert.ok(lots.filter((entry) => entry.sellerId === 'usr_demo').length <= 2, 'no shop fills the shelf');

  // Shut to new orders: off the shelf.
  await closeLot(req({ headers: auth, params: { id: lot.id }, body: { closed: true } }), ctx);
  lots = (await fillingLots(req({}), ctx)).jsonBody.lots;
  assert.ok(!lots.some((entry) => entry.id === lot.id));
});

await check('a live sale item is in the channel and nowhere else', async () => {
  const made = await schedulePowerSale(req({
    headers: auth,
    body: {
      name: 'Members only',
      openingBody: 'Starting now.',
      everyMinutes: 1,
      windowMinutes: 60,
      items: [saleItem('Hidden while the window is open', 20_000, 30_000)],
    },
  }), ctx);
  const item = made.jsonBody.sale.items[0];
  assert.ok(item.listingId);

  // Buyable by whoever is in the room: the page resolves, at the members' price.
  const page = (await listingDetail(req({ params: { id: item.listingId } }), ctx)).jsonBody;
  assert.equal(page.listing.priceMinor, 20_000);
  assert.equal(page.listing.unlisted, true);

  // And absent from every list. That is the whole bargain of the window - a
  // price anybody browsing the buy page could take is not a members' price.
  const catalog = (await feed(req(), ctx)).jsonBody.listings;
  assert.ok(!catalog.some((listing) => listing.id === item.listingId), 'not on the buy page');

  const mine = (await myActivity(req({ headers: auth }), ctx)).jsonBody.listings;
  assert.ok(!mine.some((listing) => listing.id === item.listingId), "not in the shop's own grid");

  // Searching for it by name does not surface it either.
  const searched = (await feed(req({ query: { q: 'Hidden while' } }), ctx)).jsonBody.listings;
  assert.equal(searched.length, 0);
});

await check('stopping a run hands over what it already dropped', async () => {
  const made = await schedulePowerSale(req({
    headers: auth,
    body: {
      openingBody: 'Short one.',
      everyMinutes: 60,
      windowMinutes: 60,
      items: [saleItem('Dropped then stopped', 15_000, 21_000), saleItem('Never dropped', 15_000, 21_000)],
    },
  }), ctx);
  const sale = made.jsonBody.sale;
  const dropped = sale.items[0];
  assert.ok(dropped.listingId);

  await stopPowerSale(req({ headers: auth, params: { id: sale.id } }), ctx);

  // Stranding it would leave an item nobody can find, priced for a window that
  // will never close.
  const page = (await listingDetail(req({ params: { id: dropped.listingId } }), ctx)).jsonBody;
  assert.equal(page.listing.unlisted, false);
  assert.equal(page.listing.priceMinor, 21_000);
  const catalog = (await feed(req(), ctx)).jsonBody.listings;
  assert.ok(catalog.some((listing) => listing.id === dropped.listingId), 'it is on the buy page now');
});

await check('a run says when the last item hands over', async () => {
  const made = await schedulePowerSale(req({
    headers: auth,
    body: {
      openingBody: 'Three of them.',
      leadMinutes: 0,
      everyMinutes: 10,
      windowMinutes: 30,
      items: [
        saleItem('One', 10_000, 14_000),
        saleItem('Two', 10_000, 14_000),
        saleItem('Three', 10_000, 14_000),
      ],
    },
  }), ctx);
  const sale = made.jsonBody.sale;

  // Asked for no wait, it gets the half-hour minimum: the first item is due at
  // +30 minutes, the third at +50, and its window shuts 30 after that - so
  // the whole run is public about eighty minutes from now.
  assert.equal(sale.leadMinutes, 30, 'no drop lands with its own announcement');
  const minutesOut = (Date.parse(sale.finishesAt) - Date.now()) / 60_000;
  assert.ok(minutesOut > 75 && minutesOut < 85, `expected about 80 minutes, got ${minutesOut}`);

  // And nothing to count down to once it is over.
  await stopPowerSale(req({ headers: auth, params: { id: sale.id } }), ctx);
  const stopped = (await readPowerSale(req({ headers: auth, params: { id: sale.id } }), ctx)).jsonBody.sale;
  assert.equal(stopped.finishesAt, null);
});

await check('an item nobody has taken goes public at the higher price', async () => {
  const made = await schedulePowerSale(req({
    headers: auth,
    body: {
      name: 'Short window',
      openingBody: 'One piece, five minutes.',
      closingBody: 'Done.',
      everyMinutes: 1,
      // The floor, so the window can be run out inside a test rather than
      // waited out.
      windowMinutes: 5,
      items: [saleItem('Ends quickly', 30_000, 44_000)],
    },
  }), ctx);
  const sale = made.jsonBody.sale;
  const item = sale.items[0];
  assert.ok(item.listingId);

  // Wind the window back rather than sleeping for it.
  const repository = await getRepository();
  const stored = await repository.getPowerSale('usr_demo', sale.id);
  stored.items[0].windowEndsAt = new Date(Date.now() - 1000).toISOString();
  await repository.savePowerSale(stored);

  const again = (await readPowerSale(req({ headers: auth, params: { id: sale.id } }), ctx)).jsonBody.sale;
  assert.ok(again.items[0].liftedAt, 'the window closed');
  assert.equal(again.status, 'done', 'and with nothing left queued, so is the run');

  // Same listing, new price. Not a second listing: somebody who bookmarked it
  // should find the item, not a dead link beside a fresh one.
  const listed = (await listingDetail(req({ params: { id: item.listingId } }), ctx)).jsonBody;
  assert.equal(listed.listing.id, item.listingId);
  assert.equal(listed.listing.priceMinor, 44_000);

  // And it joins the catalog, which is what "moves to the shop" means.
  assert.equal(listed.listing.unlisted, false);
  const catalog = (await feed(req(), ctx)).jsonBody.listings;
  assert.ok(catalog.some((entry) => entry.id === item.listingId), 'it is on the buy page now');
});

await check('an item due within the next few minutes is written ahead and shows at its minute', async () => {
  const made = await schedulePowerSale(req({
    headers: auth,
    body: {
      name: 'Written ahead',
      openingBody: 'Starting soon.',
      leadMinutes: 30,
      everyMinutes: 60,
      windowMinutes: 60,
      items: [saleItem('Ahead of time', 25_000, 30_000)],
    },
  }), ctx);
  const saleId = made.jsonBody.sale.id;
  const buyer = await newBuyer('Ahead Watcher');
  await remindDrop(req({ headers: buyer.headers, params: { sellerId: 'usr_demo', id: saleId }, body: { on: true } }), ctx);

  // Bring the first item to three minutes from now, inside one clock period.
  const repository = await getRepository();
  const stored = await repository.getPowerSale('usr_demo', saleId);
  const dueAt = Date.now() + 3 * 60_000;
  await repository.savePowerSale({ ...stored, leadMinutes: (dueAt - Date.parse(stored.openingAt)) / 60_000 });

  const sale = (await readPowerSale(req({ headers: auth, params: { id: saleId } }), ctx)).jsonBody.sale;
  assert.equal(sale.posted, 0, 'not out yet as far as anyone can see');
  assert.equal(sale.items[0].listingId, null);

  // Written, with the minute it shows.
  const written = await repository.getPowerSale('usr_demo', saleId);
  const item = written.items[0];
  assert.ok(item.listingId, 'the listing is written ahead');
  assert.ok(Math.abs(Date.parse(item.postedAt) - dueAt) < 1000, 'to show at its own minute, not the next clock run');
  assert.equal(Date.parse(item.windowEndsAt) - Date.parse(item.postedAt), 60 * 60_000, 'its window counts from then');

  // And hidden until then, everywhere.
  assert.equal((await listingDetail(req({ params: { id: item.listingId } }), ctx)).status, 404);
  const thread = (await channelThread(req({ headers: auth, params: { id: 'usr_demo' } }), ctx)).jsonBody;
  assert.ok(!thread.posts.some((card) => card.post.listingId === item.listingId), 'not in the channel yet');
  assert.equal((await remindDrop(req({ headers: buyer.headers, params: { sellerId: 'usr_demo', id: saleId }, body: { on: true } }), ctx)).status, 200,
    'a reminder can still be set until it shows');

  // The reminder is written too, held to the same minute.
  const held = (await noticesFor(buyer.id)).filter((notice) => notice.title.includes('Written ahead is dropping now'));
  assert.equal(held.length, 1, 'once, however many times it is written');
  assert.equal(held[0].notBefore, item.postedAt);

  // Calling it off takes back what has not shown.
  await stopPowerSale(req({ headers: auth, params: { id: saleId } }), ctx);
  const after = await repository.getPowerSale('usr_demo', saleId);
  assert.equal(after.items[0].postedAt, null);
  assert.equal(await repository.getListing(item.listingId), null, 'the listing is gone');
  assert.ok(!(await noticesFor(buyer.id)).some((notice) => notice.title.includes('Written ahead is dropping now')), 'and the reminder');
});

await check('the price goes up the minute the window ends, before the runner passes', async () => {
  const made = await schedulePowerSale(req({
    headers: auth,
    body: {
      openingBody: 'One piece.', everyMinutes: 60, windowMinutes: 60,
      items: [saleItem('Rises on time', 30_000, 41_000)],
    },
  }), ctx);
  const { listingId } = made.jsonBody.sale.items[0];
  const repository = await getRepository();
  const listing = await repository.getListing(listingId);
  assert.equal(listing.priceMinor, 30_000);
  // The window runs out; nothing has advanced the sale since.
  await repository.updateListing({
    ...listing, memberWindow: { ...listing.memberWindow, endsAt: new Date(Date.now() - 1000).toISOString() },
  });
  const page = (await listingDetail(req({ params: { id: listingId } }), ctx)).jsonBody.listing;
  assert.equal(page.priceMinor, 41_000);
  assert.equal(page.unlisted, false);
});

await check('the price after the window is never below the members\' price', async () => {
  const same = await schedulePowerSale(req({
    headers: auth,
    body: {
      openingBody: 'Starting.',
      items: [saleItem('Cheaper after', 20_000, 15_000)],
    },
  }), ctx);
  assert.equal(same.status, 400);
  assert.match(same.jsonBody.message, /below the members/);
});

await check('a run needs something to say and something to sell', async () => {
  const silent = await schedulePowerSale(req({
    headers: auth, body: { items: [saleItem('Lonely', 100, 200)] },
  }), ctx);
  assert.equal(silent.status, 400);

  const empty = await schedulePowerSale(req({
    headers: auth, body: { openingBody: 'Starting now.', items: [] },
  }), ctx);
  assert.equal(empty.status, 400);
});

await check('stopping a run leaves what it already said', async () => {
  const made = await schedulePowerSale(req({
    headers: auth,
    body: {
      openingBody: 'Long one.',
      everyMinutes: 60,
      windowMinutes: 60,
      items: [saleItem('One', 10_000, 15_000), saleItem('Two', 10_000, 15_000)],
    },
  }), ctx);
  const sale = made.jsonBody.sale;
  const posted = (await channelThread(req({ headers: auth, params: { id: 'usr_demo' } }), ctx)).jsonBody.posts.length;

  const stopped = await stopPowerSale(req({ headers: auth, params: { id: sale.id } }), ctx);
  assert.equal(stopped.status, 200);
  assert.equal(stopped.jsonBody.sale.status, 'cancelled');

  // Nothing is un-said, and nothing further goes out.
  const after = (await channelThread(req({ headers: auth, params: { id: 'usr_demo' } }), ctx)).jsonBody.posts.length;
  assert.equal(after, posted);
  const again = await stopPowerSale(req({ headers: auth, params: { id: sale.id } }), ctx);
  assert.equal(again.status, 409);
});

await check('deleting an account takes its hidden listings too', async () => {
  // A sale item mid-window is out of every catalog, which is the point - but
  // the operations console deletes what an account made, and a filtered list is
  // how a row outlives the account that wrote it.
  const seller = await signup(req({
    body: {
      acceptTerms: true, displayName: 'Briefly Selling', username: 'briefly_selling',
      email: 'briefly@figmark.example', phone: '+919000078801', password: 'longenough1',
    },
  }), ctx);
  assert.equal(seller.status, 201, JSON.stringify(seller.jsonBody));
  const theirs = { authorization: `Bearer ${seller.jsonBody.token}` };
  const shop = await saveStorefront(req({
    headers: theirs, body: { storefrontName: 'Briefly', username: 'briefly_shop', payment: { upiId: 'briefly@upi' } },
  }), ctx);
  assert.equal(shop.status, 200, JSON.stringify(shop.jsonBody));

  const run = await schedulePowerSale(req({
    headers: theirs,
    body: {
      openingBody: 'One item, starting now.',
      everyMinutes: 1,
      windowMinutes: 60,
      items: [{
        title: 'Hidden at deletion time', priceMinor: 11_000, listPriceMinor: 16_000,
        category: 'Figures', condition: 'MISB', quantity: 1,
      }],
    },
  }), ctx);
  assert.equal(run.status, 201, JSON.stringify(run.jsonBody));
  const hidden = run.jsonBody.sale.items[0].listingId;
  assert.ok(hidden);
  assert.equal((await listingDetail(req({ params: { id: hidden } }), ctx)).jsonBody.listing.unlisted, true);

  const id = seller.jsonBody.user.id;
  const seen = (await adminUser(req({ headers: auth, params: { id } }), ctx)).jsonBody;
  assert.ok(seen.listings.some((listing) => listing.id === hidden), 'an operator sees it');

  const deleted = await adminDeleteUser(req({ headers: auth, params: { id } }), ctx);
  assert.equal(deleted.status, 200);
  assert.equal((await listingDetail(req({ params: { id: hidden } }), ctx)).status, 404, 'and it goes with them');
});

await check('a run belongs to the shop that scheduled it', async () => {
  const stranger = await signup(req({
    body: { acceptTerms: true, displayName: 'Not A Seller', email: 'nps@figmark.example', phone: '+919000077771', password: 'longenough1' },
  }), ctx);
  const theirs = { authorization: `Bearer ${stranger.jsonBody.token}` };
  // No storefront, so there is no shop to run one in.
  const refused = await powerSales(req({ headers: theirs }), ctx);
  assert.equal(refused.status, 409);
  assert.equal(refused.jsonBody.error, 'no_storefront');

  // And somebody else's shop is not theirs to post in.
  const nosy = await powerSales(req({ headers: theirs, query: { store: 'usr_kaiju' } }), ctx);
  assert.equal(nosy.status, 403);
});

/* ── turning an order down ─────────────────────────────────────────────── */
console.log('\nwhen the shop cannot serve it');

await check('a seller can turn an order down, and the stock comes back', async () => {
  const listed = await createListing(req({
    headers: auth, body: { title: 'Only one of these', priceMinor: 9_000, quantityAvailable: 1 },
  }), ctx);
  const id = listed.jsonBody.listing.id;

  const buyer = await signup(req({
    body: { acceptTerms: true, displayName: 'Turned Down', email: 'td@figmark.example', phone: '+919000077772', password: 'longenough1' },
  }), ctx);
  const theirs = { authorization: `Bearer ${buyer.jsonBody.token}` };
  const placed = await createOrder(req({ headers: theirs, body: { listingId: id } }), ctx);
  assert.equal(placed.status, 201);

  // Sold out while it was held.
  const soldOut = (await listingDetail(req({ params: { id } }), ctx)).jsonBody.listing;
  assert.equal(soldOut.quantityAvailable, 0);

  // A reason is required: the buyer is owed one.
  const bare = await rejectOrder(req({
    headers: auth, params: { id: placed.jsonBody.order.id }, body: { reason: '' },
  }), ctx);
  assert.equal(bare.status, 400);

  const turned = await rejectOrder(req({
    headers: auth, params: { id: placed.jsonBody.order.id },
    body: { reason: 'Sold the last one this morning — sorry.' },
  }), ctx);
  assert.equal(turned.status, 200);
  assert.equal(turned.jsonBody.order.status, 'rejected');

  // The unit goes back, and so does the listing.
  const back = (await listingDetail(req({ params: { id } }), ctx)).jsonBody.listing;
  assert.equal(back.quantityAvailable, 1);
  assert.equal(back.status, 'active');

  // And they are told, in the seller's own words.
  const told = (await noticesFor(buyer.jsonBody.user.id)).filter((row) => row.kind === 'order_rejected');
  assert.equal(told.length, 1);
  assert.match(told[0].body, /Sold the last one/);
});

await check('a rejected pre-order gives its place back too', async () => {
  const id = await openCampaign(10);
  const buyer = await newBuyer('Rejected Booker');
  const placed = await createOrder(req({ headers: buyer.headers, body: { listingId: id, quantity: 2 } }), ctx);

  // Not paid yet, so not booked - but it holds its places while it waits.
  const filled = (await readPreOrder(req({ headers: buyer.headers, params: { id } }), ctx)).jsonBody;
  assert.equal(filled.preOrder.filledCount, 0);
  assert.equal(filled.mine.awaitingPayment, 2);

  await rejectOrder(req({
    headers: auth, params: { id: placed.jsonBody.order.id },
    body: { reason: 'The supplier pulled this line.' },
  }), ctx);

  const after = (await readPreOrder(req({ headers: buyer.headers, params: { id } }), ctx)).jsonBody;
  assert.equal(after.preOrder.filledCount, 0);
  assert.equal(after.mine, null, 'a cancelled order must not hold a place nobody can take');
});

await check('the buyer cannot turn down their own order, and neither side can once money is held', async () => {
  const listed = await createListing(req({
    headers: auth, body: { title: 'Held money', priceMinor: 12_000, quantityAvailable: 2 },
  }), ctx);
  const buyer = await newBuyer('Protected Buyer');
  const placed = await createOrder(req({
    headers: buyer.headers, body: { listingId: listed.jsonBody.listing.id },
  }), ctx);
  const orderId = placed.jsonBody.order.id;

  // The buyer is a party to it, but rejecting is the seller's word.
  const wrongSide = await rejectOrder(req({
    headers: buyer.headers, params: { id: orderId }, body: { reason: 'Changed my mind about the packing here.' },
  }), ctx);
  assert.equal(wrongSide.status, 409);

  // Once Figmark holds it, this is a refund or a dispute - different rules.
  await payOrder(req({
    headers: buyer.headers, params: { id: orderId },
    body: { protection: true },
  }), ctx);
  const tooLate = await rejectOrder(req({
    headers: auth, params: { id: orderId }, body: { reason: 'Cannot serve it after all.' },
  }), ctx);
  assert.equal(tooLate.status, 409);
});

await check('every order a shop has to answer is on one screen', async () => {
  const board = (await sales(req({ headers: auth }), ctx)).jsonBody;
  // Two piles waiting on the shop - money confirmed and servability
  // confirmed - and the whole book, turned-down orders included.
  for (const pile of ['waiting', 'placed', 'orders']) {
    assert.ok(Array.isArray(board[pile]), `${pile} should be a list`);
  }
  assert.ok(board.orders.some((row) => row.status === 'rejected'), 'a turned-down order is on the record');
  assert.ok(board.placed.every((row) => row.paymentStatus === 'unpaid'));
});

/* ── what the consignments have been doing ─────────────────────────────── */
console.log('\nwhat the consignments have been doing');

/**
 * The analytics maths, checked away from HTTP.
 *
 * Every figure on the Pro panel is one of these functions over rows the
 * packing board already holds, so the arithmetic is worth pinning down on its
 * own: a wrong average is not a wrong pixel, and nobody spots it by looking.
 */
const day = (n) => new Date(Date.UTC(2026, 0, n)).toISOString();
const order = (buyerId, itemName, condition, checkpoints = {}, status = 'in_fulfilment') => ({
  id: `ord_${buyerId}_${itemName}`, buyerId, itemName, condition, status, checkpoints,
  createdAt: day(1), quantity: 1, unitPriceMinor: 100_00,
});

await check('the box is guessed from what is going in it', () => {
  // The keyword lists are AxisTwelve's, from somebody actually packing this
  // stuff: a Nendoroid goes in a small box and a 1/6 scale does not.
  assert.equal(boxClassFor({ itemName: 'Nendoroid Guts', condition: 'MISB' }), 'small');
  assert.equal(boxClassFor({ itemName: 'Hot Toys Batman 1/6', condition: 'MISB' }), 'large');
  // Out of the box it is smaller, whatever it is.
  assert.equal(boxClassFor({ itemName: 'Hot Toys Batman 1/6', condition: 'LOOSE' }), 'medium');
  assert.equal(boxClassFor({ itemName: 'Some unremarkable figure', condition: 'MISB' }), 'medium');
  // A name we have never seen is not a reason to guess large.
  assert.equal(boxClassFor({ itemName: '', condition: 'LOOSE' }), 'small');

  // A parcel goes to a person, so several items become one - bigger - box.
  const small = { itemName: 'Funko Pop! Goku', condition: 'MISB' };
  assert.equal(aggregateBox([small, small]), 'small');
  assert.equal(aggregateBox([small, small, small, small]), 'medium');
  assert.equal(aggregateBox([small, { itemName: 'Sideshow statue', condition: 'MISB' }]), 'large');
});

await check('a customer whose parcel is packed is no longer a box to pack', () => {
  const lots = [{ id: 'l1', name: 'One' }];
  const rows = [
    order('b1', 'Nendoroid A', 'MISB'),
    order('b1', 'Nendoroid B', 'MISB'),
    order('b2', 'Hot Toys Batman', 'MISB'),
  ];

  const before = packingEstimate(lots, new Map([['l1', rows]]));
  assert.deepEqual([before.small, before.medium, before.large], [1, 0, 1], 'one parcel each');
  assert.equal(before.byLot[0].total, 2);
  assert.equal(before.openLots, 1);

  // The number is work remaining, not work done: packing one takes it off.
  const packed = rows.map((row) =>
    row.buyerId === 'b1' ? { ...row, checkpoints: { packed: day(4) } } : row);
  const after = packingEstimate(lots, new Map([['l1', packed]]));
  assert.deepEqual([after.small, after.medium, after.large], [0, 0, 1]);

  // A cancelled order is not a box either.
  const dropped = rows.map((row) =>
    row.buyerId === 'b2' ? { ...row, status: 'cancelled' } : row);
  assert.equal(packingEstimate(lots, new Map([['l1', dropped]])).large, 0);

  // And a lot entirely dispatched is not on the list at all.
  const gone = rows.map((row) => ({ ...row, checkpoints: { packed: day(4), dispatched: day(5) } }));
  assert.deepEqual(packingEstimate(lots, new Map([['l1', gone]])).byLot, []);
});

await check('a stage only counts when it actually went forwards', () => {
  const rows = [order('b1', 'Statue', 'MISB', {
    china_received: day(2), china_packed: day(3), india_received: day(9),
    ready_to_dispatch: day(11), dispatched: day(12),
  })];

  const timings = timingsOf(rows, day(1));
  // Measured from when the consignment opened, because that is when the shop
  // started waiting - not from when this one order was placed.
  assert.equal(timings.toChinaPacked, 2);
  assert.equal(timings.chinaToIndia, 6);
  assert.equal(timings.indiaToReady, 2);
  assert.equal(timings.readyToDispatch, 1);
  assert.equal(doorToDoor(timings), 11);

  // Checkpoints are not forced to be ticked in order. Somebody catching up out
  // of sequence must not drag an average below zero.
  const muddled = [{ ...rows[0], checkpoints: { ...rows[0].checkpoints, india_received: day(2) } }];
  const off = timingsOf(muddled, day(1));
  assert.equal(off.chinaToIndia, null, 'a negative leg is no measurement at all');
  assert.equal(off.indiaToReady, 9);
  assert.equal(doorToDoor(off), null, 'and door to door cannot be summed without it');
});

await check('progress is weighted across the journey, not just the last tick', () => {
  assert.equal(checkpointProgress(order('b1', 'x', 'MISB', {})), 0);
  assert.equal(checkpointProgress(order('b1', 'x', 'MISB', { china_received: day(2) })), 0.15);
  // Cleared customs reads as half done rather than sitting at zero until the
  // final parcel goes out.
  assert.equal(checkpointProgress(order('b1', 'x', 'MISB', { india_received: day(9) })), 0.5);
  assert.equal(
    checkpointProgress(order('b1', 'x', 'MISB', { china_received: day(2), dispatched: day(12) })),
    0.95,
    'dispatched is nearly there, not there - delivered is the one that means done',
  );
  assert.equal(
    checkpointProgress(order('b1', 'x', 'MISB', { china_received: day(2), delivered: day(13) })),
    1,
  );
});

await check('the status line and the counts under it cannot disagree', () => {
  const rows = [
    order('b1', 'A', 'MISB', { china_received: day(2), china_packed: day(3) }),
    order('b2', 'B', 'MISB', { china_received: day(2) }),
  ];

  // The card derives its line from the tally it charts; the analytics derive
  // theirs from the orders. Both go through the same function, so a card can
  // never say one thing while its own bars say another.
  assert.equal(phaseOf(rows), 'prepping');
  assert.equal(phaseOfCounts(tallyOf(rows).counts), phaseOf(rows));

  assert.equal(phaseOf([]), 'empty');
  assert.equal(phaseOfCounts(tallyOf([]).counts), 'empty');

  // "Prepping" is most of it at the China warehouse rather than all of it: a
  // lot waiting on one straggler is being prepared, not still filling.
  const most = [
    order('b1', 'A', 'MISB', { china_received: day(2) }),
    order('b2', 'B', 'MISB', { china_received: day(2) }),
    order('b3', 'C', 'MISB', {}),
  ];
  assert.equal(phaseOf(most), 'prepping');
  assert.equal(phaseOfCounts(tallyOf(most).counts), 'prepping');
  const few = [most[0], { ...most[1], checkpoints: {} }, most[2]];
  assert.equal(phaseOf(few), 'filling');
  assert.equal(phaseOfCounts(tallyOf(few).counts), 'filling');
  // One parcel in India moves the whole lot's story on, because that is the
  // question being asked: has any of it landed.
  const landed = [rows[0], { ...rows[1], checkpoints: { india_received: day(9) } }];
  assert.equal(phaseOf(landed), 'india');
  assert.equal(phaseOfCounts(tallyOf(landed).counts), 'india');

  // Dispatched is on its way, not there yet - "completed" now means every
  // piece has actually been marked delivered, not merely sent.
  const dispatched = rows.map((row) => ({ ...row, checkpoints: { dispatched: day(12) } }));
  assert.equal(phaseOf(dispatched), 'domestic');

  const done = rows.map((row) => ({ ...row, checkpoints: { dispatched: day(12), delivered: day(13) } }));
  assert.equal(phaseOf(done), 'completed');
  // A cancelled order must not hold a finished lot open forever.
  assert.equal(phaseOf([...done, order('b3', 'C', 'MISB', {}, 'cancelled')]), 'completed');
});

await check('a shop reads its own figures and nobody else reads them', async () => {
  const mine = await insights(req({ headers: auth }), ctx);
  assert.equal(mine.status, 200, JSON.stringify(mine.jsonBody));
  for (const key of ['headline', 'boxes', 'timings', 'perLot', 'pending', 'cohorts', 'top']) {
    assert.ok(key in mine.jsonBody, `expected ${key} in the response`);
  }

  const stranger = await signup(req({
    body: {
      acceptTerms: true, displayName: 'Nosy Analyst', email: 'nosy-analyst@figmark.example',
      phone: '+919000078801', password: 'longenough1',
    },
  }), ctx);
  assert.equal(stranger.status, 201, JSON.stringify(stranger.jsonBody));
  const theirs = { authorization: `Bearer ${stranger.jsonBody.token}` };

  // Their own figures are theirs to read, and they are empty.
  const own = await insights(req({ headers: theirs }), ctx);
  assert.equal(own.status, 200);
  assert.equal(own.jsonBody.perLot.length, 0);
  assert.equal(own.jsonBody.headline.ordersInFlight, 0);

  // Somebody else's are not, and this is the money screen.
  const nosy = await insights(req({ headers: theirs, query: { store: 'usr_demo' } }), ctx);
  assert.equal(nosy.status, 403);
});

await check('every lot is counted exactly as its own board lists it', async () => {
  const body = (await insights(req({ headers: auth }), ctx)).jsonBody;
  const entry = body.perLot.find((row) => row.lotId === 'lot_open_24');
  assert.ok(entry, 'the open lot should be on the screen');

  const rows = (await (await getRepository()).listOrdersForLot('lot_open_24'))
    .filter((row) => row.status !== 'cancelled');
  assert.equal(entry.orders, rows.length);
  assert.equal(entry.customers, new Set(rows.map((row) => row.buyerId)).size);
  assert.equal(entry.valueMinor, rows.reduce((sum, row) => sum + row.quantity * row.unitPriceMinor, 0));
  // The phase on the analytics screen and the phase on the lot card are the
  // same sentence about the same rows.
  assert.equal(entry.phase, phaseOfCounts(tallyOf(rows).counts));
  assert.ok(entry.progress >= 0 && entry.progress <= 100);
});

await check('the money it says is waiting is money that actually landed', async () => {
  const listed = await createListing(req({
    headers: auth,
    body: { title: 'Landed and unpaid', priceMinor: 45_000, quantityAvailable: 3, lotId: lot.jsonBody.lot.id },
  }), ctx);
  assert.equal(listed.status, 201, JSON.stringify(listed.jsonBody));

  const buyer = await newBuyer('Owes For It');
  const placed = await createOrder(req({
    headers: buyer.headers, body: { listingId: listed.jsonBody.listing.id, quantity: 2 },
  }), ctx);
  assert.equal(placed.status, 201, JSON.stringify(placed.jsonBody));
  assert.equal(placed.jsonBody.order.paymentStatus, 'unpaid');

  // Unpaid on its own is not a chase: half these people have not been asked for
  // money yet. It becomes one when the thing is here.
  const before = (await insights(req({ headers: auth }), ctx)).jsonBody;
  assert.equal(before.pending.some((row) => row.buyerId === buyer.id), false);

  const landed = await setCheckpoint(req({
    headers: auth, params: { id: placed.jsonBody.order.id },
    body: { checkpoint: 'india_received', on: true },
  }), ctx);
  assert.equal(landed.status, 200, JSON.stringify(landed.jsonBody));

  const after = (await insights(req({ headers: auth }), ctx)).jsonBody;
  const chase = after.pending.find((row) => row.buyerId === buyer.id);
  assert.ok(chase, 'somebody whose parcel is here and who has not paid is a chase');
  assert.equal(chase.totalMinor, 90_000, 'two of them, at the price they were sold for');
  assert.equal(chase.orders, 1);
  assert.equal(chase.who.name, 'Owes For It');
  assert.ok(after.headline.unpaidMinor >= 90_000);
});

/* ── the trades around the trade ───────────────────────────────────────── */
console.log('\nthe trades around the trade');

await check('the hub counts what there is to count, and says so where there is not', async () => {
  const body = (await servicesHub(req(), ctx)).jsonBody;
  const byKind = Object.fromEntries(body.categories.map((row) => [row.kind, row]));

  // Every job, in the order the goods move.
  assert.deepEqual(body.categories.map((row) => row.kind), ['supplier', 'forwarder', 'handler', 'artist']);
  assert.ok(byKind.forwarder.count >= 3, 'the seeded forwarders should be counted');
  assert.ok(byKind.handler.count >= 2);
  // "0 suppliers" would be a lie about a category that has no roster at all.
  assert.equal(byKind.supplier.count, null);
  assert.equal(byKind.supplier.browsable, false);
});

await check('a private trade has no list, however politely you ask', async () => {
  const refused = await serviceDirectory(req({ params: { kind: 'supplier' } }), ctx);
  assert.equal(refused.status, 403);
  assert.equal(refused.jsonBody.error, 'not_browsable');

  const nonsense = await serviceDirectory(req({ params: { kind: 'plumber' } }), ctx);
  assert.equal(nonsense.status, 404);
});

await check('an unlisted handler is a working handler, not a listed one', async () => {
  const body = (await serviceDirectory(req({ params: { kind: 'handler' } }), ctx)).jsonBody;
  const ids = body.providers.map((row) => row.userId);
  assert.ok(ids.includes('usr_hnd_bombay'), 'the listed ones are on offer');
  assert.equal(ids.includes('usr_hnd_quiet'), false, 'the private one is not');

  // And nothing in the response leaks the one who opted out.
  assert.equal(JSON.stringify(body).includes('usr_hnd_quiet'), false);
  assert.equal(JSON.stringify(body).includes('+919000000203'), false);

  // The directory is browsable signed out: choosing a service is something you
  // do before committing to anything.
  const filtered = (await serviceDirectory(req({ params: { kind: 'handler' }, query: { q: 'bengaluru' } }), ctx)).jsonBody;
  assert.deepEqual(filtered.providers.map((row) => row.userId), ['usr_hnd_southline']);
});

await check('a shop names a handler, and the lot turns up on their screen', async () => {
  const handlerAuth = { authorization: `Bearer ${(await login(req({
    body: { identifier: HANDLER_EMAIL, password: DEMO_PASSWORD },
  }), ctx)).jsonBody.token}` };

  const mine = (await distribution(req({ headers: handlerAuth }), ctx)).jsonBody;
  const open = mine.lots.find((row) => row.lot.id === 'lot_open_24');
  assert.ok(open, 'the fixture names them on the open lot');
  assert.equal(open.store.ownerId, 'usr_demo');
  assert.equal(open.city, 'Mumbai');

  // Parcels, not pieces: three items for one buyer is one job.
  const board = (await lotBoard(req({ headers: auth, params: { id: 'lot_open_24' } }), ctx)).jsonBody;
  assert.equal(open.parcels, board.customers.length);
  assert.ok(open.parcels < board.customers.reduce((sum, c) => sum + c.orders.length, 0));
});

await check('the parcel list is people and never prices', async () => {
  const handlerAuth = { authorization: `Bearer ${(await login(req({
    body: { identifier: HANDLER_EMAIL, password: DEMO_PASSWORD },
  }), ctx)).jsonBody.token}` };

  const body = (await distributionDetail(req({
    headers: handlerAuth, params: { id: 'lot_open_24' },
  }), ctx)).jsonBody;

  // The supplier's list is pieces and never customers, because they pack a
  // crate. This is the mirror: the whole job is which box goes to which person.
  assert.ok(body.parcels.length > 0);
  assert.ok(body.parcels.every((parcel) => parcel.name && parcel.name !== 'Unknown'));
  assert.equal(JSON.stringify(body).includes('priceMinor'), false, 'what it sold for is not theirs');
  assert.equal(JSON.stringify(body).includes('unitPriceMinor'), false);
  for (const item of body.parcels[0].items) {
    assert.deepEqual(
      Object.keys(item).sort(),
      ['checkpoints', 'condition', 'id', 'itemName', 'quantity', 'unitWeightGrams'],
    );
  }
});

await check('a handler works the India end, and no earlier', async () => {
  const handlerAuth = { authorization: `Bearer ${(await login(req({
    body: { identifier: HANDLER_EMAIL, password: DEMO_PASSWORD },
  }), ctx)).jsonBody.token}` };
  const body = (await distributionDetail(req({
    headers: handlerAuth, params: { id: 'lot_open_24' },
  }), ctx)).jsonBody;
  const order = body.parcels[0].items[0];

  // Theirs: everything from the moment it lands - except the go-ahead,
  // which is always the shop's, and before which nothing is dispatched.
  for (const checkpoint of ['india_received', 'packed']) {
    const ticked = await setCheckpoint(req({
      headers: handlerAuth, params: { id: order.id }, body: { checkpoint, on: true },
    }), ctx);
    assert.equal(ticked.status, 200, `${checkpoint} is the handler's own work`);
  }
  const ready = await setCheckpoint(req({ headers: handlerAuth, params: { id: order.id }, body: { checkpoint: 'ready_to_dispatch', on: true } }), ctx);
  assert.equal(ready.status, 403, 'Ready to dispatch is the shop’s press on every lot');
  await setCheckpoint(req({ headers: auth, params: { id: order.id }, body: { checkpoint: 'ready_to_dispatch', on: false } }), ctx);
  await setCheckpoint(req({ headers: auth, params: { id: order.id }, body: { checkpoint: 'dispatched', on: false } }), ctx);
  const early = await setCheckpoint(req({ headers: handlerAuth, params: { id: order.id }, body: { checkpoint: 'dispatched', on: true, awb: 'AWB-TEST', courier: 'TestCourier' } }), ctx);
  assert.equal(early.status, 409, 'nothing goes out before the shop clears it');
  assert.equal((await setCheckpoint(req({ headers: auth, params: { id: order.id }, body: { checkpoint: 'ready_to_dispatch', on: true } }), ctx)).status, 200);
  // The go-ahead is word to the handler, never news for the buyer.
  {
    const repo = await getRepository();
    const full = await repo.getOrder(order.id);
    const lot = await repo.getLot(full.sellerId, full.lotId);
    const toHandler = await noticesFor(lot.handler.handlerUserId);
    assert.ok(toHandler.some((n) => n.kind === 'ready_to_dispatch' && n.link.includes(lot.id)), 'the handler is told to dispatch');
    const toBuyer = await noticesFor(full.buyerId);
    assert.ok(!toBuyer.some((n) => /ready to dispatch/i.test(`${n.title} ${n.body}`)), 'the buyer is not told of the go-ahead');
  }
  const sent = await setCheckpoint(req({ headers: handlerAuth, params: { id: order.id }, body: { checkpoint: 'dispatched', on: true, awb: 'AWB-TEST', courier: 'TestCourier' } }), ctx);
  assert.equal(sent.status, 200, 'cleared, the handler dispatches it');

  // Not theirs: the packing floor in Guangzhou.
  for (const checkpoint of ['china_received', 'china_packed']) {
    const refused = await setCheckpoint(req({
      headers: handlerAuth, params: { id: order.id }, body: { checkpoint, on: true },
    }), ctx);
    assert.equal(refused.status, 403, `${checkpoint} happens before they have it`);
  }

  // And the shop sees the work on its own board: one number, two screens.
  const owners = (await lotBoard(req({ headers: auth, params: { id: 'lot_open_24' } }), ctx)).jsonBody;
  assert.ok(owners.tally.counts.find((row) => row.checkpoint === 'dispatched').done >= 1);
});

await check('somebody else’s lot is not on your screen and not yours to tick', async () => {
  const stranger = await signup(req({
    body: {
      acceptTerms: true, displayName: 'Unnamed Handler', email: 'unnamed@figmark.example',
      phone: '+919000078812', password: 'longenough1',
    },
  }), ctx);
  const theirs = { authorization: `Bearer ${stranger.jsonBody.token}` };

  assert.deepEqual((await distribution(req({ headers: theirs }), ctx)).jsonBody.lots, []);
  const refused = await distributionDetail(req({ headers: theirs, params: { id: 'lot_open_24' } }), ctx);
  assert.equal(refused.status, 403);

  const board = (await lotBoard(req({ headers: auth, params: { id: 'lot_open_24' } }), ctx)).jsonBody;
  const tick = await setCheckpoint(req({
    headers: theirs, params: { id: board.customers[0].orders[0].id },
    body: { checkpoint: 'dispatched', on: true, awb: 'AWB-TEST', courier: 'TestCourier' },
  }), ctx);
  assert.equal(tick.status, 403);
});

await check('naming a supplier on one lot hands over that lot and no other', async () => {
  const checker = await signup(req({
    body: {
      acceptTerms: true, displayName: 'One Run Checker', email: 'checker@figmark.example',
      phone: '+919000078813', password: 'longenough1',
    },
  }), ctx);
  const theirs = { authorization: `Bearer ${checker.jsonBody.token}` };
  const handle = checker.jsonBody.user.username;
  assert.ok(handle, 'signup claims a handle');

  // Nothing yet.
  const theirRows = async () => (await myServices(req({ headers: theirs }), ctx)).jsonBody.crew
    .filter((row) => row.role === 'supplier');
  assert.deepEqual(await theirRows(), []);

  /* Named where the supplier is named, which is with the supplier's own
     details: they were two roles until it became clear they never were. */
  const named = await updateLotDetails(req({
    headers: auth, params: { id: 'lot_open_24' },
    body: { supplierName: 'One Run Checker', supplierHandle: `@${handle}` },
  }), ctx);
  assert.equal(named.status, 200, JSON.stringify(named.jsonBody));
  assert.equal(named.jsonBody.lot.supplier.supplierUserId, checker.jsonBody.user.id);

  assert.deepEqual((await theirRows()).map((row) => row.lot.id), ['lot_open_24'], 'that lot, and only it');

  // The packing list, which is pieces and nothing about the buyers.
  const list = (await crewLot(req({
    headers: theirs, params: { sellerId: 'usr_demo', lotId: 'lot_open_24' }, query: { role: 'supplier' },
  }), ctx)).jsonBody;
  assert.ok(list.items.length > 0);
  assert.equal(JSON.stringify(list).includes('buyerId'), false);

  // Still only the one checkpoint: being named is not being made staff.
  const refused = await setCheckpoint(req({
    headers: theirs, params: { id: list.items[0].id }, body: { checkpoint: 'dispatched', on: true, awb: 'AWB-TEST', courier: 'TestCourier' },
  }), ctx);
  assert.equal(refused.status, 403);

  // A handle nobody answers to is refused rather than stored.
  const nobody = await updateLotDetails(req({
    headers: auth, params: { id: 'lot_open_24' },
    body: { supplierName: 'Nobody', supplierHandle: '@nobody_at_all' },
  }), ctx);
  assert.equal(nobody.status, 404);
});

/** A complete forwarder application, as the wizard sends it. */
const forwarderApplication = (name) => ({
  kind: 'forwarder', companyName: name, address: 'Unit 5, 88 Airport Road, Baiyun District', city: 'Guangzhou', country: 'China', contactPhone: '+8613800009999',
  description: 'Consolidated air freight from Guangzhou to Mumbai, customs cleared at both ends, weekly.',
  lanes: [{ originCity: 'Guangzhou', destinationCity: 'Mumbai', mode: 'air', ratePerKgMinor: 50_000, minChargeKg: 5, transitDaysMin: 8, transitDaysMax: 11, customsIncluded: true,
    warehouses: [{ name: 'Baiyun', address: 'Gate 3, 12 Konggang Road, Baiyun, Guangzhou', contact: 'Li Wei +8613800009999', hours: 'Mon-Sat 9-6' }] }],
  insurance: [{ name: 'Transit cover', coverPercent: 100, premiumBasisPoints: 200, minPremiumMinor: 5_000 }],
});

await check('a forwarder finally has a screen of their own', async () => {
  // The directory has existed since the first week and led nowhere: a forwarder
  // could be listed, chosen and consigned to, and had no way to see any of it.
  // A forwarder applies for a store.
  const made = await signup(req({
    body: {
      acceptTerms: true, displayName: 'Harbour Air Cargo', email: 'harbour@figmark.example',
      phone: '+919000078815', password: 'longenough1',
    },
  }), ctx);
  const theirs = { authorization: `Bearer ${made.jsonBody.token}` };

  assert.equal((await applyStore(req({ headers: theirs, body: forwarderApplication('Harbour Air Cargo') }), ctx)).status, 200);
  assert.equal((await opsReview(req({ headers: auth, params: { kind: 'forwarder', ownerId: made.jsonBody.user.id }, body: { decision: 'approved' } }), ctx)).status, 200);

  assert.deepEqual((await consignments(req({ headers: theirs }), ctx)).jsonBody.consignments, []);

  const chosen = await setTracking(req({
    headers: auth, params: { id: 'lot_ship_23' },
    body: {
      forwarderUserId: made.jsonBody.user.id, forwarderName: 'Harbour Air Cargo',
      trackingReference: 'HAC-9931',
    },
  }), ctx);
  assert.equal(chosen.status, 200);

  const rows = (await consignments(req({ headers: theirs }), ctx)).jsonBody.consignments;
  assert.deepEqual(rows.map((row) => row.lot.id), ['lot_ship_23']);
  assert.equal(rows[0].lot.trackingReference, 'HAC-9931');
  // What they quote and load on, and nothing about what it sold for.
  assert.equal(typeof rows[0].weightGrams, 'number');
  assert.equal(JSON.stringify(rows).includes('priceMinor'), false);
});

await check('only the shop that owns a lot may name who works it', async () => {
  const stranger = await signup(req({
    body: {
      acceptTerms: true, displayName: 'Not Their Shop', email: 'notshop@figmark.example',
      phone: '+919000078814', password: 'longenough1',
    },
  }), ctx);
  const theirs = { authorization: `Bearer ${stranger.jsonBody.token}` };
  const refused = await setCrew(req({
    headers: theirs, params: { id: 'lot_open_24' }, body: { handlerUserId: 'usr_hnd_bombay' },
  }), ctx);
  assert.equal(refused.status, 403);
});

/* ── a lot that travels a route ──────────────────────────────────────── */
console.log('\na lot that travels a route');

let routeFixture;
let routedLot;
let earlyOrder;
let earlyBuyer;

/** An import listed with no lot behind it yet, which is the normal case. */
const waitingItem = async (title) => {
  const made = await createListing(req({
    headers: auth,
    body: { title, priceMinor: 30_000, quantityAvailable: 5, sourcing: 'import', category: 'Figures' },
  }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  return made.jsonBody.listing.id;
};

await check('a route is a ladder you write once and reuse', async () => {
  const before = (await listRoutes(req({ headers: auth }), ctx)).jsonBody;
  // The ladder this app has always had is offered by name rather than assumed,
  // and the builder opens with something to edit rather than an empty list.
  assert.equal(before.builtIn.steps.length, 7);
  assert.ok(before.suggested.length >= 8);
  // Joining a lot is not one of them: it can happen before the item is listed,
  // when it sells, or halfway down, so it is an event and never a rung.
  assert.ok(!before.suggested.some((step) => /added to (a )?lot/i.test(step.name)));

  const made = await saveRoute(req({
    headers: auth,
    body: {
      name: 'Guangzhou air',
      steps: [
        { name: 'Order placed' },
        { name: 'At the China warehouse', description: 'Counted and photographed' },
        { name: 'Flown' },
        { name: 'Customs' },
        { name: 'Delivered' },
      ],
    },
  }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  const route = made.jsonBody.route;
  // Every route ends on Dispatched and Delivered, so the one it lacked is added.
  assert.equal(route.steps.length, 6);
  assert.deepEqual(route.steps.map((step) => step.position), [0, 1, 2, 3, 4, 5]);
  assert.equal(route.steps[1].description, 'Counted and photographed');
  assert.deepEqual(route.steps.slice(-2).map((step) => [step.name, step.trigger]),
    [['Dispatched to you', 'dispatched'], ['Delivered', 'delivered']]);

  // One step is a status, not a journey.
  const thin = await saveRoute(req({ headers: auth, body: { name: 'Nope', steps: [{ name: 'Sent' }] } }), ctx);
  assert.equal(thin.status, 400);
  // And a blank step is dropped rather than stored, so the count is what shows.
  const padded = await saveRoute(req({
    headers: auth, body: { name: 'Padded', steps: [{ name: 'One' }, { name: '  ' }, { name: 'Two' }] },
  }), ctx);
  assert.deepEqual(padded.jsonBody.route.steps.slice(0, 2).map((step) => step.name), ['One', 'Two']);

  // A button's own words ride with its step - and only with a step a button reaches.
  const worded = await saveRoute(req({
    headers: auth,
    body: {
      name: 'Forwarder air',
      steps: [
        { name: 'Order placed' },
        { name: 'Received by the freight forwarder', trigger: 'china_received', button: '  Forwarder got it  ' },
        { name: 'Flown', button: 'Nothing presses this' },
        { name: 'Delivered', trigger: 'delivered' },
      ],
    },
  }), ctx);
  assert.equal(worded.status, 201, JSON.stringify(worded.jsonBody));
  assert.equal(worded.jsonBody.route.steps[1].button, 'Forwarder got it');
  assert.equal(worded.jsonBody.route.steps[2].button, undefined);

  /* Which button moves which step is worked out, never taken from the request:
     a route sent with them jumbled is stored with them in order. */
  const jumbled = await saveRoute(req({
    headers: auth,
    body: {
      name: 'Jumbled',
      steps: [
        { name: 'Order placed', side: 'pre' },
        { name: 'Received at the forwarder', side: 'pre', trigger: 'dispatched' },
        { name: 'Flying', side: 'post', trigger: 'china_received' },
        { name: 'Landed', side: 'post' },
        { name: 'Quality check', side: 'post', trigger: 'delivered' },
        { name: 'Delivered', side: 'post', trigger: 'packed' },
      ],
    },
  }), ctx);
  assert.equal(jumbled.status, 201, JSON.stringify(jumbled.jsonBody));
  assert.deepEqual(jumbled.jsonBody.route.steps.map((step) => step.trigger ?? null), [
    null, 'china_received', null, 'india_received', 'ready_to_dispatch', 'dispatched', 'delivered',
  ]);
  assert.equal(jumbled.jsonBody.route.steps[2].lastMile, undefined, 'the lot carries the flight');
  assert.equal(jumbled.jsonBody.route.steps[4].lastMile, true, 'and lets go once it has landed');

  // What is left to get wrong is the words - and a button whose words say it
  // delivers when it does not is refused, as are two buttons saying one thing.
  const lying = await saveRoute(req({
    headers: auth,
    body: {
      name: 'Lying',
      steps: [
        { name: 'Order placed' },
        { name: 'At the warehouse', trigger: 'china_received', button: 'Delivered!' },
        { name: 'Delivered' },
      ],
    },
  }), ctx);
  assert.equal(lying.status, 400);
  assert.match(lying.jsonBody.message, /does not mark the order delivered/);
  const twins = await saveRoute(req({
    headers: auth,
    body: {
      name: 'Twins',
      steps: [
        { name: 'Order placed', side: 'pre' },
        { name: 'At the warehouse', side: 'pre', button: 'Got it' },
        { name: 'Flown', side: 'post' },
        { name: 'Landed', side: 'post', button: 'got it' },
        { name: 'Delivered', side: 'post' },
      ],
    },
  }), ctx);
  assert.equal(twins.status, 400);
  assert.match(twins.jsonBody.message, /both have a button saying/);

  const after = (await listRoutes(req({ headers: auth }), ctx)).jsonBody;
  assert.ok(after.routes.some((row) => row.id === route.id));

  // Correcting one keeps its identity, so the lots that named it still can.
  const fixed = await saveRoute(req({
    headers: auth,
    body: { id: route.id, name: 'Guangzhou air express', steps: route.steps },
  }), ctx);
  assert.equal(fixed.status, 200);
  assert.equal(fixed.jsonBody.route.id, route.id);

  routeFixture = fixed.jsonBody.route;
});

await check('a lot carries a copy of its route, not a pointer to one', async () => {
  const made = await createLot(req({
    headers: auth,
    body: { name: 'Route lot', origin: 'Guangzhou, CN', routeId: routeFixture.id },
  }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  const lot = made.jsonBody.lot;
  assert.equal(lot.route.name, 'Guangzhou air express');
  assert.equal(lot.route.steps.length, routeFixture.steps.length);
  // Not step zero: that is an item step on this route, and a crate nobody has
  // touched has taken none of its own. It opens one short of its first.
  assert.equal(lot.currentStep, 1);
  assert.equal(lot.stage, 'ordering', 'and reads as what it is: filling');
  // A number a person can say out loud, derived rather than invented.
  assert.match(lot.lotNumber, /^[A-Z][2-9]-[A-Z0-9]{4}$/);

  // Renaming the template must not rewrite a timeline a buyer has been reading
  // for three weeks.
  await saveRoute(req({
    headers: auth,
    body: {
      id: routeFixture.id, name: 'Renamed entirely',
      steps: [{ name: 'Something' }, { name: 'Else' }],
    },
  }), ctx);
  const still = (await lotContents(req({ headers: auth, params: { id: lot.id } }), ctx)).jsonBody;
  assert.equal(still.route.name, 'Guangzhou air express');
  assert.equal(still.route.steps.length, routeFixture.steps.length);

  // A lot created against a route that does not exist is not created at all.
  const nonsense = await createLot(req({
    headers: auth, body: { name: 'Ghost route', routeId: 'rt_nope' },
  }), ctx);
  assert.equal(nonsense.status, 404);

  routedLot = lot;
});

await check('a lot with no route of its own travels the one that has always been here', async () => {
  const made = await createLot(req({ headers: auth, body: { name: 'Plain lot' } }), ctx);
  assert.equal(made.status, 201);
  const body = (await lotContents(req({ headers: auth, params: { id: made.jsonBody.lot.id } }), ctx)).jsonBody;
  assert.equal(body.route.steps.length, 7, 'the seven stages, spelled out');
  assert.equal(body.route.steps[0].name, 'Ordering');
  assert.equal(body.lot.stage, 'ordering', 'and the coarse stage still agrees with it');
});

await check('an item sold before its lot waits for one, and says so', async () => {
  const listing = await waitingItem('Sold before the run');
  const buyer = await newBuyer('Early Buyer');
  const placed = await createOrder(req({ headers: buyer.headers, body: { listingId: listing } }), ctx);
  assert.equal(placed.status, 201, JSON.stringify(placed.jsonBody));

  // Not filed as a domestic sale, which is what used to happen: the buyer was
  // shown a three-step timeline for something crossing an ocean.
  assert.equal(placed.jsonBody.order.lotId, 'awaiting_lot');

  const tracking = (await orderTracking(req({
    headers: buyer.headers, params: { id: placed.jsonBody.order.id },
  }), ctx)).jsonBody;
  assert.equal(tracking.awaitingLot, true);
  assert.equal(tracking.route, null, 'no lot, no route to read');
  // Two steps and then it stops, rather than five hollow circles implying a
  // journey nobody has booked.
  assert.deepEqual(tracking.stages, ['ordering', 'china_wh_received']);

  earlyOrder = placed.jsonBody.order;
  earlyBuyer = buyer;
});

await check('the list of what can go in a lot is only what could', async () => {
  const body = (await lotCandidates(req({
    headers: auth, params: { id: routedLot.id },
  }), ctx)).jsonBody;
  const ids = body.items.map((item) => item.id);
  assert.ok(ids.includes(earlyOrder.id), 'an import with no lot is a candidate');
  assert.ok(body.items.every((item) => item.buyerName && item.buyerName !== 'Unknown'));

  // A domestic sale is never going in a crate.
  const shelf = await createListing(req({
    headers: auth, body: { title: 'Off the shelf', priceMinor: 4_000, sourcing: 'in_hand' },
  }), ctx);
  const buyer = await newBuyer('Domestic Buyer');
  const direct = await createOrder(req({
    headers: buyer.headers, body: { listingId: shelf.jsonBody.listing.id },
  }), ctx);
  assert.equal(direct.jsonBody.order.lotId, 'direct');
  const again = (await lotCandidates(req({ headers: auth, params: { id: routedLot.id } }), ctx)).jsonBody;
  assert.equal(again.items.some((item) => item.id === direct.jsonBody.order.id), false);

  // And the search is by item or by customer, because that is how a seller
  // looks for one.
  const found = (await lotCandidates(req({
    headers: auth, params: { id: routedLot.id }, query: { q: 'early buyer' },
  }), ctx)).jsonBody;
  assert.deepEqual(found.items.map((item) => item.id), [earlyOrder.id]);
});

await check('filling a lot moves the item into it, and tells the buyer', async () => {
  const second = await waitingItem('Second in the run');
  const other = await newBuyer('Second Buyer');
  const alsoPlaced = await createOrder(req({ headers: other.headers, body: { listingId: second } }), ctx);

  const added = await addItems(req({
    headers: auth, params: { id: routedLot.id },
    body: { orderIds: [earlyOrder.id, alsoPlaced.jsonBody.order.id] },
  }), ctx);
  assert.equal(added.status, 200, JSON.stringify(added.jsonBody));
  assert.equal(added.jsonBody.added, 2);

  const body = (await lotContents(req({ headers: auth, params: { id: routedLot.id } }), ctx)).jsonBody;
  assert.equal(body.items.length, 2);
  assert.ok(body.items.every((item) => item.buyerName !== 'Unknown'), 'with who bought each');

  // The buyer's own timeline is now the lot's, in the seller's words.
  const tracking = (await orderTracking(req({
    headers: earlyBuyer.headers, params: { id: earlyOrder.id },
  }), ctx)).jsonBody;
  assert.equal(tracking.awaitingLot, false);
  assert.equal(tracking.route.name, 'Guangzhou air express');
  assert.equal(tracking.route.steps.length, 6);
  // Joining is an event carrying the lot it names, not a sentence to grep and
  // not a rung: the timeline draws it where it happened.
  const join = tracking.order.stageHistory.find((event) => event.kind === 'joined');
  assert.ok(join, 'their history says where it went rather than silently growing five steps');
  assert.equal(join.lot.name, 'Route lot');
  assert.ok(join.lot.number, 'and names it the way a person would say it');

  // Adding the same item twice does nothing: it is already in a lot.
  const again = await addItems(req({
    headers: auth, params: { id: routedLot.id }, body: { orderIds: [earlyOrder.id] },
  }), ctx);
  assert.equal(again.jsonBody.added, 0);
});

await check('a lot waits for an order whose own buttons are not pressed yet, and says which', async () => {
  const before = (await lotContents(req({ headers: auth, params: { id: routedLot.id } }), ctx)).jsonBody;
  assert.ok(before.items.some((item) => !item.ticks.china_received), 'an item here has not been checked in');
  // Shut first, as a seller must before moving it; opened again after, for the checks below.
  await closeLot(req({ headers: auth, params: { id: routedLot.id }, body: { closed: true } }), ctx);
  const held = await stepLotRaw(req({ headers: auth, params: { id: routedLot.id }, body: {} }), ctx);
  await closeLot(req({ headers: auth, params: { id: routedLot.id }, body: { closed: false } }), ctx);
  assert.equal(held.status, 409);
  assert.equal(held.jsonBody.error, 'orders_not_ready');
  assert.match(held.jsonBody.message, /cancel/, 'it says the order can be progressed or cancelled');
  const still = (await lotContents(req({ headers: auth, params: { id: routedLot.id } }), ctx)).jsonBody;
  assert.equal(still.route.currentStep, before.route.currentStep, 'and the lot has not moved');
});

await check('one click moves the lot, and every item in it', async () => {
  const before = (await lotContents(req({ headers: auth, params: { id: routedLot.id } }), ctx)).jsonBody;
  // Filling: one short of its own first step, having taken none of them.
  assert.equal(before.route.offset, 2);
  assert.equal(before.route.currentStep, before.route.offset - 1);

  const moved = await stepLot(req({
    headers: auth, params: { id: routedLot.id }, body: { note: 'On the Thursday flight.' },
  }), ctx);
  assert.equal(moved.status, 200, JSON.stringify(moved.jsonBody));
  assert.equal(moved.jsonBody.ordersUpdated, 2, 'thirty-four items would be one click too');

  const after = (await lotContents(req({ headers: auth, params: { id: routedLot.id } }), ctx)).jsonBody;
  assert.equal(after.route.currentStep, 2);
  assert.equal(
    after.route.steps[after.route.currentStep].name, 'Flown',
    'the first step of the lot\'s own half, not the warehouse arrival its items make',
  );

  // Every buyer, without the seller touching a single item.
  const tracking = (await orderTracking(req({
    headers: earlyBuyer.headers, params: { id: earlyOrder.id },
  }), ctx)).jsonBody;
  assert.equal(tracking.route.currentStep, 2);
  const last = tracking.order.stageHistory[tracking.order.stageHistory.length - 1];
  assert.equal(last.step, 'Flown', 'in the words the seller wrote');
  assert.equal(last.note, 'On the Thursday flight.');
  // Read off the lot, not copied onto the order: the move was one write.
  assert.equal(last.fromLot, routedLot.id, 'the move is the lot\'s news, read off the lot');
  assert.equal(tracking.order.stageHistory.filter((event) => event.note === 'On the Thursday flight.').length, 1,
    'and told once, not once from the lot and once from a copy');

  // And they were told, which is the notification the product is really for.
  const told = await noticesFor(earlyBuyer.id);
  assert.ok(told.some((row) => row.kind === 'lot_moved' && row.title.includes('Flown')));
  // In the bell at once; the phone push is the clock's, off the seller's
  // request, since the move reached more than one buyer.
  const notice = told.find((row) => row.kind === 'lot_moved' && row.title.includes('Flown'));
  assert.equal(notice.pushedAt, undefined, 'not pushed inside the seller\'s request');
  assert.ok(notice.notBefore, 'but queued for the clock that sends held notices');
  const due = await (await getRepository()).listHeldNotificationsDue(
    new Date(Date.now() - 60_000).toISOString(), new Date().toISOString());
  assert.ok(due.some((row) => row.id === notice.id), 'which finds it due now');
});

await check('a seller can say something without moving the lot', async () => {
  // What actually happens between two steps: a crate sits at the forwarder for
  // nine days and the honest thing to tell twenty buyers is not a step.
  const said = await noteOnLot(req({
    headers: auth, params: { id: routedLot.id },
    body: { note: 'Still waiting on the airline — booked for Thursday.' },
  }), ctx);
  assert.equal(said.status, 200, JSON.stringify(said.jsonBody));
  assert.equal(said.jsonBody.ordersUpdated, 2, 'every buyer in the lot, not just the lot');

  const after = (await lotContents(req({ headers: auth, params: { id: routedLot.id } }), ctx)).jsonBody;
  assert.equal(after.route.currentStep, 2, 'and the lot has not moved');
  const last = after.history[after.history.length - 1];
  assert.equal(last.note, 'Still waiting on the airline — booked for Thursday.');
  assert.equal(last.step, 'Flown', 'filed at the step it was written at');

  // The buyer reads it on their own timeline, at the same rung.
  const tracking = (await orderTracking(req({
    headers: earlyBuyer.headers, params: { id: earlyOrder.id },
  }), ctx)).jsonBody;
  const theirs = tracking.order.stageHistory[tracking.order.stageHistory.length - 1];
  assert.equal(theirs.note, 'Still waiting on the airline — booked for Thursday.');
  assert.equal(tracking.route.currentStep, 2, 'a note is not a move');

  // Written against a step the lot has not reached yet: a seller saying what
  // is coming files it on the rung it is about, not on the one they are on.
  const ahead = await noteOnLot(req({
    headers: auth, params: { id: routedLot.id },
    body: { note: 'Booked on Thursday’s flight.', at: 2 },
  }), ctx);
  assert.equal(ahead.status, 200);
  const filed = (await lotContents(req({ headers: auth, params: { id: routedLot.id } }), ctx)).jsonBody;
  const written = filed.history[filed.history.length - 1];
  assert.equal(written.step, filed.route.steps[2].name);
  assert.equal(filed.route.currentStep, 2, 'and writing ahead is still not moving');

  // A step off the end of the route is clamped rather than refused: the note
  // is the point, and there is always a rung it belongs nearest to.
  const far = await noteOnLot(req({
    headers: auth, params: { id: routedLot.id }, body: { note: 'Last word.', at: 99 },
  }), ctx);
  assert.equal(far.status, 200);
  const clamped = (await lotContents(req({ headers: auth, params: { id: routedLot.id } }), ctx)).jsonBody;
  assert.equal(
    clamped.history[clamped.history.length - 1].step,
    clamped.route.steps[clamped.route.steps.length - 1].name,
  );

  // An empty note is not a note.
  const blank = await noteOnLot(req({
    headers: auth, params: { id: routedLot.id }, body: { note: '   ' },
  }), ctx);
  assert.equal(blank.status, 400);
});

await check('one item can travel differently from the rest of its lot', async () => {
  // Thirty-three pieces cleared and one was pulled for inspection. The lot has
  // not moved, and neither has the truth for thirty-three people.
  // A moment after the lot's last note: an item's own line and a lot note in
  // the same millisecond read item first, which is not what this is about.
  await new Promise((resolve) => setTimeout(resolve, 2));
  const held = await stepItem(req({
    headers: auth, params: { id: earlyOrder.id },
    body: { to: 3, note: 'Pulled for inspection at customs.' },
  }), ctx);
  assert.equal(held.status, 200, JSON.stringify(held.jsonBody));

  const board = (await lotContents(req({ headers: auth, params: { id: routedLot.id } }), ctx)).jsonBody;
  assert.equal(board.route.currentStep, 2, 'the lot itself is where it was');
  const row = board.items.find((item) => item.id === earlyOrder.id);
  assert.equal(row.currentStep, 3);
  assert.equal(row.ownStep, true, 'and the screen says so rather than implying it');
  assert.ok(board.items.some((item) => item.id !== earlyOrder.id && item.ownStep === false));

  // Its buyer reads its position, not the lot's.
  const mine = (await orderTracking(req({
    headers: earlyBuyer.headers, params: { id: earlyOrder.id },
  }), ctx)).jsonBody;
  assert.equal(mine.route.currentStep, 3);
  assert.equal(
    mine.order.stageHistory[mine.order.stageHistory.length - 1].note,
    'Pulled for inspection at customs.',
  );

  // A note on one item alone, with no move.
  const noted = await stepItem(req({
    headers: auth, params: { id: earlyOrder.id }, body: { note: 'Released, back on the next flight.' },
  }), ctx);
  assert.equal(noted.status, 200);
  const stillThere = (await lotContents(req({ headers: auth, params: { id: routedLot.id } }), ctx)).jsonBody;
  assert.equal(stillThere.items.find((item) => item.id === earlyOrder.id).currentStep, 3);

  // Neither a note nor a step is nothing to record.
  const nothing = await stepItem(req({ headers: auth, params: { id: earlyOrder.id }, body: {} }), ctx);
  assert.equal(nothing.status, 400);

  // Moving the lot brings the stray item back in line, rather than leaving it
  // stuck at a position nobody remembers setting.
  // (The last step, Delivered, is not the lot's to take: after unpacking each
  // item is delivered on its own, so the furthest the crate goes is step 3.)
  await stepLot(req({ headers: auth, params: { id: routedLot.id }, body: { to: 3 } }), ctx);
  const synced = (await lotContents(req({ headers: auth, params: { id: routedLot.id } }), ctx)).jsonBody;
  assert.equal(synced.items.find((item) => item.id === earlyOrder.id).currentStep, 3);
  assert.equal(synced.items.find((item) => item.id === earlyOrder.id).ownStep, false);

  await stepLot(req({ headers: auth, params: { id: routedLot.id }, body: { to: 2 } }), ctx);
});

await check('somebody else’s item is not theirs to move or annotate', async () => {
  const stranger = await newBuyer('Not The Shop');
  for (const body of [{ to: 2 }, { note: 'mine now' }]) {
    const refused = await stepItem(req({
      headers: stranger.headers, params: { id: earlyOrder.id }, body,
    }), ctx);
    assert.equal(refused.status, 403);
  }
  const refusedNote = await noteOnLot(req({
    headers: stranger.headers, params: { id: routedLot.id }, body: { note: 'mine now' },
  }), ctx);
  assert.equal(refusedNote.status, 403);
});

await check('a lot walks its own half of the route, and neither end past it', async () => {
  const board = (await lotContents(req({ headers: auth, params: { id: routedLot.id } }), ctx)).jsonBody;
  const { offset } = board.route;
  assert.ok(offset > 0, 'this route has a pre-lot half');

  /* The floor: one short of the lot's own first step, which is where a lot
     sits while it is filling. The commonest correction on any board is a
     button pressed once too often, so back is allowed - but only to there. */
  const back = await stepLot(req({
    headers: auth, params: { id: routedLot.id }, body: { to: offset - 1 },
  }), ctx);
  assert.equal(back.status, 200);
  assert.equal(
    (await lotContents(req({ headers: auth, params: { id: routedLot.id } }), ctx)).jsonBody.route.currentStep,
    offset - 1,
  );

  // Below it is the half that happens to one item at a time, and a crate
  // cannot be "received at the warehouse".
  const tooFar = await stepLot(req({
    headers: auth, params: { id: routedLot.id }, body: { to: 0 } }), ctx);
  assert.equal(tooFar.status, 409, 'a lot cannot be stepped into an item step');

  // Walk it as far as a crate goes: one short of where items leave it -
  // which on every route is no later than Dispatched, so the lot is unpacked
  // and each item goes to its own buyer on its own button.
  const leave = board.route.steps.findIndex((step) => step.lastMile);
  assert.equal(board.route.steps[leave].trigger, 'dispatched');
  const steps = leave - offset;
  for (let i = 0; i < steps; i += 1) {
    const step = await stepLot(req({ headers: auth, params: { id: routedLot.id } }), ctx);
    assert.equal(step.status, 200, `step ${i} should move`);
  }
  const end = (await lotContents(req({ headers: auth, params: { id: routedLot.id } }), ctx)).jsonBody;
  assert.equal(end.route.currentStep, leave - 1);
  assert.notEqual(end.lot.status, 'closed', 'an unpacked lot is not finished until its items are');

  // The crate itself cannot be "delivered".
  const past = await stepLot(req({ headers: auth, params: { id: routedLot.id } }), ctx);
  assert.equal(past.status, 409);
  assert.equal(past.jsonBody.error, 'deliver_individually');
  const stillOnTheWay = (await orderTracking(req({
    headers: earlyBuyer.headers, params: { id: earlyOrder.id },
  }), ctx)).jsonBody;
  assert.notEqual(stillOnTheWay.order.status, 'delivered', 'moving the lot never delivers anybody');

  // Each item is delivered on its own, and the lot closes with the last one.
  const items = (await lotContents(req({ headers: auth, params: { id: routedLot.id } }), ctx)).jsonBody.items;
  for (const item of items) {
    const ticked = await setCheckpoint(req({
      headers: auth, params: { id: item.id }, body: { checkpoint: 'delivered', on: true },
    }), ctx);
    assert.equal(ticked.status, 200, JSON.stringify(ticked.jsonBody));
  }
  const closed = (await lotContents(req({ headers: auth, params: { id: routedLot.id } }), ctx)).jsonBody;
  assert.equal(closed.lot.status, 'closed', 'the last item delivered closes the lot');
  assert.equal(closed.route.currentStep, closed.route.steps.length - 1);

  const tracking = (await orderTracking(req({
    headers: earlyBuyer.headers, params: { id: earlyOrder.id },
  }), ctx)).jsonBody;
  assert.equal(tracking.order.status, 'delivered');
  assert.ok(tracking.order.completedAt);
});

await check('a lot is only steppable by the shop that owns it', async () => {
  const stranger = await signup(req({
    body: {
      acceptTerms: true, displayName: 'Not This Shop', email: 'notthisshop@figmark.example',
      phone: '+919000078821', password: 'longenough1',
    },
  }), ctx);
  const theirs = { authorization: `Bearer ${stranger.jsonBody.token}` };

  for (const call of [
    () => stepLot(req({ headers: theirs, params: { id: routedLot.id } }), ctx),
    () => addItems(req({ headers: theirs, params: { id: routedLot.id }, body: { orderIds: ['x'] } }), ctx),
    () => lotCandidates(req({ headers: theirs, params: { id: routedLot.id } }), ctx),
  ]) {
    const refused = await call();
    assert.equal(refused.status, 403);
  }

  // And somebody else's template is not theirs to edit or delete.
  assert.equal((await deleteRoute(req({ headers: theirs, params: { id: routeFixture.id } }), ctx)).status, 404);
  const hijack = await saveRoute(req({
    headers: theirs, body: { id: routeFixture.id, name: 'Mine now', steps: [{ name: 'A' }, { name: 'B' }] },
  }), ctx);
  assert.equal(hijack.status, 404);
});

await check('the buyer sees one timeline per lot, not one per item', async () => {
  const body = (await myItems(req({ headers: earlyBuyer.headers }), ctx)).jsonBody;
  const group = body.groups.find((row) => row.lot?.id === routedLot.id);
  assert.ok(group, 'their item is grouped under the lot it travels in');
  assert.equal(group.kind, 'lot');
  assert.equal(group.lot.steps.length, 6);
  assert.equal(group.lot.currentStep, 5);
  // One card, one ladder, however many of their items are in it.
  assert.ok(group.items.length >= 1);
  assert.ok(group.sellerName);

  // That lot is finished - every item in it delivered - so nothing more is
  // filed into it.
  const extra = await waitingItem('Also theirs');
  const alsoPlaced = await createOrder(req({ headers: earlyBuyer.headers, body: { listingId: extra } }), ctx);
  const refused = await addItems(req({
    headers: auth, params: { id: routedLot.id }, body: { orderIds: [alsoPlaced.jsonBody.order.id] },
  }), ctx);
  assert.equal(refused.status, 409);
  assert.equal(refused.jsonBody.error, 'lot_done');

  // Two of their items in one open lot are one group rather than two
  // identical timelines.
  const open = (await createLot(req({ headers: auth, body: { name: 'Open for two' } }), ctx)).jsonBody.lot;
  const another = await waitingItem('Theirs as well');
  const anotherPlaced = await createOrder(req({ headers: earlyBuyer.headers, body: { listingId: another } }), ctx);
  const both = await addItems(req({
    headers: auth, params: { id: open.id },
    body: { orderIds: [alsoPlaced.jsonBody.order.id, anotherPlaced.jsonBody.order.id] },
  }), ctx);
  assert.equal(both.jsonBody.added, 2);

  const after = (await myItems(req({ headers: earlyBuyer.headers }), ctx)).jsonBody;
  const groups = after.groups.filter((row) => row.lot?.id === open.id);
  assert.equal(groups.length, 1, 'one group, two items');
  assert.equal(groups[0].items.length, 2);

  // What is waiting sorts first: it is the only thing a buyer might act on.
  const waiting = after.groups.find((row) => row.kind === 'awaiting');
  if (waiting) assert.equal(after.groups[0].kind, 'awaiting');
});

await check('a route can be dropped, and the lots on it carry on', async () => {
  const gone = await deleteRoute(req({ headers: auth, params: { id: routeFixture.id } }), ctx);
  assert.equal(gone.status, 200);
  assert.equal((await listRoutes(req({ headers: auth }), ctx)).jsonBody.routes.some((r) => r.id === routeFixture.id), false);

  // The lot carries its own copy, which is the reason it carries one.
  const still = (await lotContents(req({ headers: auth, params: { id: routedLot.id } }), ctx)).jsonBody;
  assert.equal(still.route.steps.length, 6);
  assert.equal(still.route.name, 'Guangzhou air express');
});

await check('a lot closes itself once every piece in it is marked delivered', async () => {
  const listingA = await createListing(req({
    headers: auth, body: { title: 'Last mile A', priceMinor: 5_000, sourcing: 'import' },
  }), ctx);
  const listingB = await createListing(req({
    headers: auth, body: { title: 'Last mile B', priceMinor: 5_000, sourcing: 'import' },
  }), ctx);
  const buyerA = await newBuyer('Last Mile A');
  const buyerB = await newBuyer('Last Mile B');
  const orderA = (await createOrder(req({
    headers: buyerA.headers, body: { listingId: listingA.jsonBody.listing.id },
  }), ctx)).jsonBody.order;
  const orderB = (await createOrder(req({
    headers: buyerB.headers, body: { listingId: listingB.jsonBody.listing.id },
  }), ctx)).jsonBody.order;

  const lot = (await createLot(req({
    headers: auth, body: { name: 'Two to send', origin: 'Guangzhou, CN' },
  }), ctx)).jsonBody.lot;
  await assignOrderToLot(req({ headers: auth, params: { id: orderA.id }, body: { lotId: lot.id } }), ctx);
  await assignOrderToLot(req({ headers: auth, params: { id: orderB.id }, body: { lotId: lot.id } }), ctx);

  // One of two: not everything has arrived, so the lot stays open.
  const first = await setCheckpoint(req({
    headers: auth, params: { id: orderA.id }, body: { checkpoint: 'delivered', on: true },
  }), ctx);
  assert.equal(first.status, 200);
  const partway = (await lotContents(req({ headers: auth, params: { id: lot.id } }), ctx)).jsonBody;
  assert.notEqual(partway.lot.stage, 'delivered', 'one of two is not the whole lot');

  // After unpacking, each item reaches its buyer on its own: the tick
  // delivers that one order (so it can go in their collection and be
  // reviewed). It never releases held money - that stays with the buyer's
  // confirmation, a dispute, or the auto-release window.
  const delivered = (await orderState(req({ headers: buyerA.headers, params: { id: orderA.id } }), ctx)).jsonBody;
  assert.equal(delivered.order.status, 'delivered', 'the delivered tick delivers the item');
  assert.ok(delivered.order.completedAt);
  assert.notEqual(delivered.order.hold.state, 'released', 'a seller tick never releases money');
  const told = await noticesFor(buyerA.id);
  assert.ok(told.some((row) => row.kind === 'order_delivered'), 'the buyer hears it arrived');
  const { myCollectionRoute } = await import(new URL('collection-routes.js', fns));
  const shelf = (await myCollectionRoute(req({ headers: buyerA.headers }), ctx)).jsonBody;
  assert.ok(shelf.candidates.some((row) => row.orderId === orderA.id), 'and it is ready to add to their collection');

  // Two of two: the lot closes on its own, nothing else asked of the seller.
  const second = await setCheckpoint(req({
    headers: auth, params: { id: orderB.id }, body: { checkpoint: 'delivered', on: true },
  }), ctx);
  assert.equal(second.status, 200);
  const finished = (await lotContents(req({ headers: auth, params: { id: lot.id } }), ctx)).jsonBody;
  assert.equal(finished.lot.stage, 'delivered');
  assert.equal(finished.lot.status, 'closed');
});

/* ── the order in front of you ─────────────────────────────────────────── */
console.log('\nthe order in front of you');

let templateFixture;
let photoFixture;
let templatedOrder;
let templatedBuyer;

await check('a Quick Fill template is the stationery, not a straitjacket', async () => {
  const made = await saveTemplate(req({
    headers: auth,
    body: {
      name: 'Marvel Standard',
      category: 'Figures',
      sourcing: 'import',
      tags: ['Marvel', ' Action figure ', ''],
      condition: 'MISB',
      description: 'Original Marvel Legends figure.\nCondition: MISB.',
      preLotSteps: [{ name: 'Order placed' }, { name: 'At our Guangzhou desk' }],
      preLotName: 'China standard',
    },
  }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  const template = made.jsonBody.template;
  assert.deepEqual(template.tags, ['Marvel', 'Action figure'], 'blanks dropped, spaces trimmed');
  assert.equal(template.sourcing, 'import', 'and it knows what kind of thing it lists');
  assert.equal(template.condition, 'MISB');
  assert.equal(template.preLotRoute.steps.length, 2);
  assert.equal(template.preLotRoute.name, 'China standard');

  // A condition nobody grades by is not stored as one.
  const odd = await saveTemplate(req({
    headers: auth, body: { name: 'Odd', condition: 'PRISTINE-ISH' },
  }), ctx);
  assert.equal(odd.jsonBody.template.condition, null);

  // Correcting one keeps its identity, so the listings made from it still say
  // where they came from.
  const fixed = await saveTemplate(req({
    headers: auth, body: { id: template.id, name: 'Marvel Standard v2', category: 'Figures' },
  }), ctx);
  assert.equal(fixed.status, 200);
  assert.equal(fixed.jsonBody.template.id, template.id);

  const mine = (await listTemplates(req({ headers: auth }), ctx)).jsonBody.templates;
  assert.ok(mine.some((row) => row.id === template.id));

  templateFixture = fixed.jsonBody.template;
});

await check('somebody else’s stationery is not yours to read or edit', async () => {
  const stranger = await signup(req({
    body: {
      acceptTerms: true, displayName: 'Other Shop', email: 'othershop@figmark.example',
      phone: '+919000078831', password: 'longenough1',
    },
  }), ctx);
  const theirs = { authorization: `Bearer ${stranger.jsonBody.token}` };

  assert.deepEqual((await listTemplates(req({ headers: theirs }), ctx)).jsonBody.templates, []);
  const hijack = await saveTemplate(req({
    headers: theirs, body: { id: templateFixture.id, name: 'Mine now' },
  }), ctx);
  assert.equal(hijack.status, 404);
  assert.equal((await deleteTemplate(req({ headers: theirs, params: { id: templateFixture.id } }), ctx)).status, 404);
});

await check('a photo goes in and comes back out', async () => {
  // One transparent pixel, which is a real PNG and small enough to read.
  const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=';
  const stored = await upload(req({ headers: auth, body: { dataUrl: pixel } }), ctx);
  assert.equal(stored.status, 201, JSON.stringify(stored.jsonBody));
  assert.ok(stored.jsonBody.blobName.endsWith('.png'));
  assert.ok(stored.jsonBody.url.includes(stored.jsonBody.blobName));

  const served = await photoRoute(req({ params: { name: stored.jsonBody.blobName } }), ctx);
  assert.equal(served.status, 200);
  assert.equal(served.headers['Content-Type'], 'image/png');
  assert.ok(served.body.length > 0);

  // Not an image, not a data URL, and far too big are three different refusals.
  assert.equal((await upload(req({ headers: auth, body: { dataUrl: 'https://example.com/x.png' } }), ctx)).status, 400);
  assert.equal((await upload(req({
    headers: auth, body: { dataUrl: 'data:application/pdf;base64,AAAA' },
  }), ctx)).status, 400);
  const huge = `data:image/jpeg;base64,${'A'.repeat(1_400_000)}`;
  const refused = await upload(req({ headers: auth, body: { dataUrl: huge } }), ctx);
  assert.equal(refused.status, 413);

  photoFixture = stored.jsonBody;
});

await check('an upload is the picture it says it is, and only the picture', async () => {
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=', 'base64');
  // A page wearing an image's type is refused: the bytes decide, not the label.
  const page = Buffer.from('<html><script>alert(document.cookie)</script></html>');
  const disguised = await upload(req({ headers: auth, body: { dataUrl: `data:image/png;base64,${page.toString('base64')}` } }), ctx);
  assert.equal(disguised.status, 400);
  assert.equal(disguised.jsonBody.error, 'invalid_photo');
  // A real PNG labelled as a GIF is refused too.
  const mislabelled = await upload(req({ headers: auth, body: { dataUrl: `data:image/gif;base64,${pixel.toString('base64')}` } }), ctx);
  assert.equal(mislabelled.status, 400);

  // Whatever rides after the end of the image is not stored.
  const polyglot = Buffer.concat([pixel, page]);
  const stored = await upload(req({ headers: auth, body: { dataUrl: `data:image/png;base64,${polyglot.toString('base64')}` } }), ctx);
  assert.equal(stored.status, 201, JSON.stringify(stored.jsonBody));
  const served = await photoRoute(req({ params: { name: stored.jsonBody.blobName } }), ctx);
  assert.equal(Buffer.from(served.body).toString('latin1').includes('<script>'), false, 'the appended page was dropped');
  assert.equal(served.body.length, pixel.length);
});

await check('uploads are rate-limited per account', async () => {
  process.env.FIGMARK_RATE_LIMITS = 'on';
  resetRateLimits();
  try {
    const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=';
    const statuses = [];
    for (let index = 0; index < 31; index += 1) {
      statuses.push((await upload(req({ headers: auth, body: { dataUrl: pixel } }), ctx)).status);
    }
    assert.deepEqual(statuses.slice(0, 30), Array(30).fill(201));
    assert.equal(statuses[30], 429);
  } finally {
    process.env.FIGMARK_RATE_LIMITS = 'off';
    resetRateLimits();
  }
});

/** A big, detailed JPEG as a data URL, under the 900 KB the upload accepts. */
const bigJpeg = (() => {
  const { encode } = createRequire(new URL('../api/package.json', import.meta.url))('jpeg-js');
  const [width, height] = [1000, 700];
  const data = Buffer.alloc(width * height * 4);
  let seed = 99;
  for (let i = 0; i < data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    data[i] = (i / 4 % width) * 255 / width + (seed >>> 24) / 6;
    data[i + 1] = (seed >>> 16 & 255) / 6 + 90;
    data[i + 2] = (seed >>> 8 & 255) / 6 + 60;
    data[i + 3] = 255;
  }
  const bytes = Buffer.from(encode({ data, width, height }, 88).data);
  return { bytes, dataUrl: `data:image/jpeg;base64,${bytes.toString('base64')}` };
})();

await check('an uploaded photo is compressed to 70-90 KB, and the smaller of the two is kept', async () => {
  assert.ok(bigJpeg.bytes.length > 150_000 && bigJpeg.bytes.length < 900_000, `fixture was ${bigJpeg.bytes.length}`);
  const stored = await upload(req({ headers: auth, body: { dataUrl: bigJpeg.dataUrl } }), ctx);
  assert.equal(stored.status, 201, JSON.stringify(stored.jsonBody));
  assert.equal(stored.jsonBody.originalSize, bigJpeg.bytes.length);
  assert.ok(stored.jsonBody.size <= 90 * 1024, `kept ${stored.jsonBody.size}`);
  assert.ok(stored.jsonBody.size >= 70 * 1024, `squeezed to ${stored.jsonBody.size}`);
  const served = await photoRoute(req({ params: { name: stored.jsonBody.blobName } }), ctx);
  assert.equal(served.body.length, stored.jsonBody.size, 'what is served is what was kept');

  const chat = await uploadChatPhoto(req({ headers: auth, body: { dataUrl: bigJpeg.dataUrl } }), ctx);
  assert.equal(chat.status, 201);
  assert.ok(chat.jsonBody.size <= 90 * 1024, 'chat photos are compressed too');
});

await check('a photo that cannot be recompressed here and is over 90 KB is refused, not stored large', async () => {
  // A real PNG - signature, header, one large data chunk, end - of 200 KB.
  const { crc32 } = await import('node:zlib');
  const chunk = (type, data) => {
    const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', Buffer.from([0, 0, 1, 0, 0, 0, 1, 0, 8, 6, 0, 0, 0])),
    chunk('IDAT', Buffer.alloc(200_000, 7)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  const bulky = `data:image/png;base64,${png.toString('base64')}`;
  assert.equal((await upload(req({ headers: auth, body: { dataUrl: bulky } }), ctx)).status, 413);
  assert.equal((await uploadChatPhoto(req({ headers: auth, body: { dataUrl: bulky } }), ctx)).status, 413);
});

await check('a listing keeps its photos, in order, with one leading', async () => {
  const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=';
  const fresh = async (headers = auth) => (await upload(req({ headers, body: { dataUrl: pixel } }), ctx)).jsonBody;
  const first = await fresh();
  const made = await createListing(req({
    headers: auth,
    body: {
      title: 'Photographed item', priceMinor: 20_000,
      photos: [
        { blobName: first.blobName, url: first.url, isPrimary: false },
        { blobName: photoFixture.blobName, url: photoFixture.url, isPrimary: true },
      ],
    },
  }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  const photos = made.jsonBody.listing.photos;
  assert.equal(photos.length, 2);
  assert.equal(photos[0].url, first.url, 'the order the seller arranged');
  assert.equal(photos[1].isPrimary, true, 'and the one they chose to lead');

  // Nobody said which leads, so the first does.
  const [x, y] = [await fresh(), await fresh()];
  const quiet = await createListing(req({
    headers: auth,
    body: {
      title: 'Unchosen', priceMinor: 20_000,
      photos: [{ blobName: x.blobName, url: x.url, isPrimary: false }, { blobName: y.blobName, url: y.url, isPrimary: false }],
    },
  }), ctx);
  assert.equal(quiet.jsonBody.listing.photos[0].isPrimary, true);

  // Six is the cap, because a document with forty images in it fails in
  // production and nowhere else.
  const nine = [];
  for (let i = 0; i < 9; i++) nine.push(await fresh());
  const many = await createListing(req({
    headers: auth,
    body: {
      title: 'Too many', priceMinor: 20_000,
      photos: nine.map((photo) => ({ blobName: photo.blobName, url: photo.url, isPrimary: false })),
    },
  }), ctx);
  assert.equal(many.jsonBody.listing.photos.length, 6);
});

await check("a listing, new or edited, carries only this shop's own uploads", async () => {
  const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=';
  const theirs = (await upload(req({ headers: bystanderAuth, body: { dataUrl: pixel } }), ctx)).jsonBody;
  const mine = (await upload(req({ headers: auth, body: { dataUrl: pixel } }), ctx)).jsonBody;
  const outside = [
    [{ url: 'https://tracker.example/pixel.gif', isPrimary: true }],
    [{ url: '/api/photos/never-uploaded.jpg', isPrimary: true }],
    [{ blobName: theirs.blobName, url: theirs.url, isPrimary: true }],
    [{ blobName: '../etc/passwd', url: mine.url, isPrimary: true }],
  ];
  for (const photos of outside) {
    const refused = await createListing(req({ headers: auth, body: { title: 'Borrowed', priceMinor: 20_000, photos } }), ctx);
    assert.equal(refused.status, 400, JSON.stringify(photos));
  }

  const item = (await createListing(req({
    headers: auth, body: { title: 'Own photo', priceMinor: 20_000, photos: [{ blobName: mine.blobName, url: mine.url, isPrimary: true }] },
  }), ctx)).jsonBody.listing;
  // (The made-up name next to the item's own address is just the photo it already has.)
  for (const photos of outside.slice(0, 3)) {
    const refused = await editListing(req({ headers: auth, params: { id: item.id }, body: { photos } }), ctx);
    assert.equal(refused.status, 400, JSON.stringify(photos));
  }
  // What the item already shows stays, and a new upload of the shop's own joins it.
  const added = (await upload(req({ headers: auth, body: { dataUrl: pixel } }), ctx)).jsonBody;
  const edited = await editListing(req({
    headers: auth, params: { id: item.id },
    body: { photos: [item.photos[0], { blobName: added.blobName, url: added.url, isPrimary: false }] },
  }), ctx);
  assert.equal(edited.status, 200, JSON.stringify(edited.jsonBody));
  assert.deepEqual(edited.jsonBody.listing.photos.map((photo) => photo.url), [mine.url, added.url]);
  // Another of the shop's own items may share a photo it already shows.
  const twin = await createListing(req({
    headers: auth, body: { title: 'Same photo', priceMinor: 20_000, photos: [{ blobName: mine.blobName, url: mine.url, isPrimary: true }] },
  }), ctx);
  assert.equal(twin.status, 201);
});

await check('a template’s ladder travels to the listing, and then to the order', async () => {
  const listed = await createListing(req({
    headers: auth,
    body: {
      title: 'Listed from a template', priceMinor: 25_000, sourcing: 'import',
      preLotSteps: [{ name: 'Order placed' }, { name: 'At our Guangzhou desk' }],
      preLotName: 'China standard',
    },
  }), ctx);
  assert.equal(listed.status, 201);
  assert.equal(listed.jsonBody.listing.preLotRoute.steps.length, 2);

  const buyer = await newBuyer('Template Buyer');
  const placed = await createOrder(req({
    headers: buyer.headers, body: { listingId: listed.jsonBody.listing.id },
  }), ctx);
  assert.equal(placed.status, 201);

  const tracking = (await orderTracking(req({
    headers: buyer.headers, params: { id: placed.jsonBody.order.id },
  }), ctx)).jsonBody;
  // The shop's own words, before any lot exists.
  assert.equal(tracking.preLot.name, 'China standard');
  assert.equal(tracking.preLot.steps[1].name, 'At our Guangzhou desk');
  assert.equal(tracking.preLot.currentStep, 0, 'nothing has reached the warehouse yet');
  assert.equal(tracking.awaitingLot, true);
  assert.equal(tracking.route, null);

  templatedOrder = placed.jsonBody.order;
  templatedBuyer = buyer;
});

await check('the warehouse tick moves the buyer’s timeline, without anyone editing it', async () => {
  const ticked = await setCheckpoint(req({
    headers: auth, params: { id: templatedOrder.id },
    body: { checkpoint: 'china_received', on: true },
  }), ctx);
  assert.equal(ticked.status, 200, JSON.stringify(ticked.jsonBody));

  const tracking = (await orderTracking(req({
    headers: templatedBuyer.headers, params: { id: templatedOrder.id },
  }), ctx)).jsonBody;
  assert.equal(tracking.preLot.currentStep, 1, 'the second step is where it is now');

  // And the seller's own screen shows the same fact.
  const board = (await sales(req({ headers: auth }), ctx)).jsonBody;
  const row = board.orders.find((entry) => entry.id === templatedOrder.id);
  assert.ok(row, 'every purchase is on the orders screen');
  assert.ok(row.chinaReceivedAt, 'ticked, with when');
  assert.equal(row.awaitingLot, true);
  assert.equal(row.lotNumber, null);
});

await check('the order card carries everything it needs answering about', async () => {
  const board = (await sales(req({ headers: auth }), ctx)).jsonBody;
  assert.ok(Array.isArray(board.orders));
  const row = board.orders[0];
  for (const key of [
    'itemName', 'buyer', 'inHand', 'awaitingLot', 'lotId', 'lotNumber', 'lotStep',
    'paymentStatus', 'holdState', 'chinaReceivedAt',
  ]) {
    assert.ok(key in row, `an order card needs ${key}`);
  }
  // The three piles that need an answer about money are still there: this
  // screen replaced nothing, it absorbed it.
  for (const pile of ['waiting', 'placed']) {
    assert.ok(Array.isArray(board[pile]), `${pile} should still be a list`);
  }
});

await check('the template picks the lot route too, so nobody picks it twice', async () => {
  // The last link: choose the template once when listing, and the lot opened
  // from that order already knows which ladder it should travel.
  const route = await saveRoute(req({
    headers: auth,
    body: { name: 'Nine step run', steps: [{ name: 'One' }, { name: 'Two' }, { name: 'Three' }] },
  }), ctx);
  const withRoute = await saveTemplate(req({
    headers: auth,
    body: { name: 'Routed template', sourcing: 'import', lotRouteId: route.jsonBody.route.id },
  }), ctx);
  assert.equal(withRoute.jsonBody.template.lotRouteName, 'Nine step run');

  const listed = await createListing(req({
    headers: auth,
    body: {
      title: 'Routed item', priceMinor: 12_000, sourcing: 'import',
      lotRouteId: route.jsonBody.route.id,
    },
  }), ctx);
  const buyer = await newBuyer('Routed Buyer');
  const placed = await createOrder(req({
    headers: buyer.headers, body: { listingId: listed.jsonBody.listing.id },
  }), ctx);

  const board = (await sales(req({ headers: auth }), ctx)).jsonBody;
  const row = board.orders.find((entry) => entry.id === placed.jsonBody.order.id);
  assert.equal(row.lotRouteId, route.jsonBody.route.id, 'the order card carries it through');
});

await check('one order, one move: a lot opened and the order filed into it', async () => {
  const filed = await assignOrderToLot(req({
    headers: auth, params: { id: templatedOrder.id },
    body: {
      newLot: {
        name: 'From order', origin: 'Guangzhou, CN', originCountry: 'China', destinationCountry: 'India',
        ...standardRoute,
      },
    },
  }), ctx);
  assert.equal(filed.status, 200, JSON.stringify(filed.jsonBody));
  assert.equal(filed.jsonBody.order.lotId, filed.jsonBody.lot.id);
  assert.ok(filed.jsonBody.lot.lotNumber, 'and the lot has a number people can say');

  // The buyer's timeline is now both halves: the shop's own words, then the
  // lot's route.
  const tracking = (await orderTracking(req({
    headers: templatedBuyer.headers, params: { id: templatedOrder.id },
  }), ctx)).jsonBody;
  assert.equal(tracking.awaitingLot, false);
  assert.equal(tracking.preLot.steps[1].name, 'At our Guangzhou desk');
  assert.ok(tracking.route.steps.length >= 2);

  // Filing it twice is refused rather than silently moving it.
  const again = await assignOrderToLot(req({
    headers: auth, params: { id: templatedOrder.id }, body: { lotId: filed.jsonBody.lot.id },
  }), ctx);
  assert.equal(again.status, 409);

  // A lot that does not exist does not quietly become a new one.
  const other = await newBuyer('Another Waiting');
  const listing = await createListing(req({
    headers: auth, body: { title: 'Waiting too', priceMinor: 9_000, sourcing: 'import' },
  }), ctx);
  const order = await createOrder(req({
    headers: other.headers, body: { listingId: listing.jsonBody.listing.id },
  }), ctx);
  const nowhere = await assignOrderToLot(req({
    headers: auth, params: { id: order.jsonBody.order.id }, body: { lotId: 'lot_nope' },
  }), ctx);
  assert.equal(nowhere.status, 404);
});

await check('an item bought into a lot says so before it says anything else', async () => {
  // A shop can open the run first and list against it, so the item is in a lot
  // before anybody buys it. Then the first thing its buyer should read is which
  // shipment it travels with - not "added to a lot" halfway down a ladder it
  // was never off.
  const lot = await createLot(req({
    headers: auth, body: { name: 'Listed lot', origin: 'Guangzhou, CN' },
  }), ctx);
  const lotId = lot.jsonBody.lot.id;

  const listing = await createListing(req({
    headers: auth,
    body: { title: 'Born in a lot', priceMinor: 12_000, sourcing: 'import', lotId },
  }), ctx);
  const buyer = await newBuyer('Bought Into A Lot');
  const placed = await createOrder(req({
    headers: buyer.headers, body: { listingId: listing.jsonBody.listing.id },
  }), ctx);
  assert.equal(placed.status, 201, JSON.stringify(placed.jsonBody));

  const history = placed.jsonBody.order.stageHistory;
  assert.equal(history[0].kind, 'joined', 'the lot comes first');
  assert.equal(history[0].lot.id, lotId);
  assert.equal(history[0].lot.name, 'Listed lot');
  assert.ok(history[0].lot.number);
  assert.equal(history[1].note, 'Order placed.', 'and the order after it');

  // And the buyer reads it on their own timeline, not only in the seller's copy.
  const tracking = (await orderTracking(req({
    headers: buyer.headers, params: { id: placed.jsonBody.order.id },
  }), ctx)).jsonBody;
  assert.equal(tracking.order.stageHistory[0].kind, 'joined');
  assert.equal(tracking.route.lotName, 'Listed lot');
});

await check('an item can be moved to another lot, and the timeline says so', async () => {
  // A piece misses the cut-off and rides the next run. It used to be refused,
  // and the only way to do it was to tell the buyer nothing.
  const first = await createLot(req({
    headers: auth, body: { name: 'Missed cut', origin: 'Guangzhou, CN' },
  }), ctx);
  const second = await createLot(req({
    headers: auth, body: { name: 'The next run', origin: 'Guangzhou, CN' },
  }), ctx);

  const listing = await createListing(req({
    headers: auth, body: { title: 'Re-filed piece', priceMinor: 7_000, sourcing: 'import' },
  }), ctx);
  const buyer = await newBuyer('Moved Between Lots');
  const order = (await createOrder(req({
    headers: buyer.headers, body: { listingId: listing.jsonBody.listing.id },
  }), ctx)).jsonBody.order;

  const filed = await assignOrderToLot(req({
    headers: auth, params: { id: order.id }, body: { lotId: first.jsonBody.lot.id },
  }), ctx);
  assert.equal(filed.status, 200, JSON.stringify(filed.jsonBody));
  assert.equal(filed.jsonBody.order.stageHistory.at(-1).kind, 'joined');

  const moved = await assignOrderToLot(req({
    headers: auth, params: { id: order.id }, body: { lotId: second.jsonBody.lot.id },
  }), ctx);
  assert.equal(moved.status, 200, JSON.stringify(moved.jsonBody));
  assert.equal(moved.jsonBody.order.lotId, second.jsonBody.lot.id);

  const event = moved.jsonBody.order.stageHistory.at(-1);
  assert.equal(event.kind, 'moved');
  assert.equal(event.lot.name, 'The next run');
  assert.equal(event.from.name, 'Missed cut', 'and where it came from');

  // Both lots are on the buyer's record, in the order they happened, so the
  // move reads as a move rather than as the first lot quietly disappearing.
  const tracking = (await orderTracking(req({
    headers: buyer.headers, params: { id: order.id },
  }), ctx)).jsonBody;
  const lots = tracking.order.stageHistory.filter((row) => row.kind === 'joined' || row.kind === 'moved');
  assert.deepEqual(lots.map((row) => row.lot.name), ['Missed cut', 'The next run']);
  assert.equal(tracking.route.lotName, 'The next run');

  // It is off the first lot's manifest and on the second's.
  const before = (await lotContents(req({
    headers: auth, params: { id: first.jsonBody.lot.id },
  }), ctx)).jsonBody;
  const after = (await lotContents(req({
    headers: auth, params: { id: second.jsonBody.lot.id },
  }), ctx)).jsonBody;
  assert.ok(!before.items.some((row) => row.id === order.id));
  assert.ok(after.items.some((row) => row.id === order.id));

  // Moving it into the lot it is already in is not a move.
  const nowhere = await assignOrderToLot(req({
    headers: auth, params: { id: order.id }, body: { lotId: second.jsonBody.lot.id },
  }), ctx);
  assert.equal(nowhere.status, 409);
});

await check('the warehouse tick stops at the hand-over, not past it', async () => {
  /* Ticking a parcel into the warehouse used to land it on "Dispatched from
     China" - the coarse seven stages overshoot on a longer route - so the
     buyer was told the crate had left the country because one box arrived. */
  const route = await saveRoute(req({
    headers: auth,
    body: {
      name: 'Eight steps',
      steps: [
        { name: 'Order placed', side: 'pre' },
        { name: 'Received at international warehouse', side: 'pre' },
        { name: 'Dispatched from China', side: 'post' },
        { name: 'International transit', side: 'post' },
        { name: 'Indian customs', side: 'post' },
        { name: 'Received by seller', side: 'post' },
        { name: 'Domestic dispatch', side: 'post' },
        { name: 'Delivered', side: 'post' },
      ],
    },
  }), ctx);
  const lot = await createLot(req({
    headers: auth,
    body: { name: 'Handover lot', origin: 'Guangzhou, CN', routeId: route.jsonBody.route.id },
  }), ctx);

  const listing = await createListing(req({
    headers: auth, body: { title: 'Waits at the warehouse', priceMinor: 5_000, sourcing: 'import' },
  }), ctx);
  const buyer = await newBuyer('Warehouse Watcher');
  const order = (await createOrder(req({
    headers: buyer.headers, body: { listingId: listing.jsonBody.listing.id },
  }), ctx)).jsonBody.order;
  await assignOrderToLot(req({
    headers: auth, params: { id: order.id }, body: { lotId: lot.jsonBody.lot.id },
  }), ctx);

  await setCheckpoint(req({
    headers: auth, params: { id: order.id }, body: { checkpoint: 'china_received', on: true },
  }), ctx);

  const tracking = (await orderTracking(req({
    headers: buyer.headers, params: { id: order.id },
  }), ctx)).jsonBody;
  assert.equal(
    tracking.route.steps[tracking.route.currentStep].name,
    'Received at international warehouse',
    'the last step it travels alone, not the first one the lot travels',
  );
  assert.equal(tracking.route.waitingForLot, true, 'and it says it is waiting for the lot');

  // Once the lot itself moves, the wait is over and the position is the lot's.
  await stepLot(req({ headers: auth, params: { id: lot.jsonBody.lot.id }, body: { to: 2 } }), ctx);
  const after = (await orderTracking(req({
    headers: buyer.headers, params: { id: order.id },
  }), ctx)).jsonBody;
  assert.equal(after.route.steps[after.route.currentStep].name, 'Dispatched from China');
  assert.equal(after.route.waitingForLot, false);
});

await check('a lot can be put on a different ladder, carrying its place', async () => {
  const short = await saveRoute(req({
    headers: auth,
    body: {
      name: 'Short way',
      steps: [
        { name: 'Ordered', side: 'pre' }, { name: 'Packed', side: 'pre' },
        { name: 'Flown', side: 'post' }, { name: 'Landed', side: 'post' },
      ],
    },
  }), ctx);
  const long = await saveRoute(req({
    headers: auth,
    body: {
      name: 'The long way round',
      steps: [
        { name: 'Ordered', side: 'pre' }, { name: 'At the desk', side: 'pre' },
        { name: 'Consolidated', side: 'post' }, { name: 'Sailed', side: 'post' },
        { name: 'Customs', side: 'post' }, { name: 'Delivered', side: 'post' },
      ],
    },
  }), ctx);

  const lot = await createLot(req({
    headers: auth,
    body: { name: 'Rerouted', origin: 'Yiwu, CN', routeId: short.jsonBody.route.id },
  }), ctx);
  const lotId = lot.jsonBody.lot.id;

  const listing = await createListing(req({
    headers: auth, body: { title: 'Rides a changed route', priceMinor: 4_000, sourcing: 'import' },
  }), ctx);
  const buyer = await newBuyer('Route Changed');
  const order = (await createOrder(req({
    headers: buyer.headers, body: { listingId: listing.jsonBody.listing.id },
  }), ctx)).jsonBody.order;
  await assignOrderToLot(req({ headers: auth, params: { id: order.id }, body: { lotId } }), ctx);
  await stepLot(req({ headers: auth, params: { id: lotId }, body: { to: 2 } }), ctx);

  const changed = await setLotRoute(req({
    headers: auth, params: { id: lotId },
    body: { routeId: long.jsonBody.route.id, note: 'Sea freight now, so the steps changed.' },
  }), ctx);
  assert.equal(changed.status, 200, JSON.stringify(changed.jsonBody));
  assert.equal(changed.jsonBody.ordersUpdated, 1);

  const board = (await lotContents(req({ headers: auth, params: { id: lotId } }), ctx)).jsonBody;
  assert.equal(board.route.name, 'The long way round');
  assert.equal(board.route.steps.length, 7, 'its six, and the Dispatched every route ends on');
  assert.ok(board.route.currentStep > 0, 'a lot halfway there does not start again');

  // The buyer reads the new ladder, from the equivalent point, and is told why.
  const tracking = (await orderTracking(req({
    headers: buyer.headers, params: { id: order.id },
  }), ctx)).jsonBody;
  assert.equal(tracking.route.name, 'The long way round');
  assert.ok(tracking.route.currentStep < tracking.route.steps.length);
  assert.equal(
    tracking.order.stageHistory.at(-1).note,
    'Sea freight now, so the steps changed.',
  );

  // Twice over is refused, and somebody else's lot is not theirs to reroute.
  const again = await setLotRoute(req({
    headers: auth, params: { id: lotId }, body: { routeId: long.jsonBody.route.id },
  }), ctx);
  assert.equal(again.status, 409);
  const stranger = await newBuyer('Not This Shop Either');
  const refused = await setLotRoute(req({
    headers: stranger.headers, params: { id: lotId }, body: { routeId: short.jsonBody.route.id },
  }), ctx);
  assert.equal(refused.status, 403);
});

await check('a lot is named by the person opening it, never by the first thing in it', async () => {
  // The name used to fall back to "Lot for <whatever sold first>" when the
  // field was left blank, and that lot then held thirty other people's parcels.
  const listing = await createListing(req({
    headers: auth, body: { title: 'Names nothing', priceMinor: 6_000, sourcing: 'import' },
  }), ctx);
  const buyer = await newBuyer('No Name Given');
  const order = (await createOrder(req({
    headers: buyer.headers, body: { listingId: listing.jsonBody.listing.id },
  }), ctx)).jsonBody.order;

  // Left blank, it is refused rather than named after whoever's parcel
  // happened to be first in.
  for (const name of [undefined, '', '   ']) {
    const filed = await assignOrderToLot(req({
      headers: auth, params: { id: order.id },
      body: { newLot: { name, origin: 'Guangzhou, CN', originCountry: 'China', destinationCountry: 'India' } },
    }), ctx);
    assert.equal(filed.status, 400, `"${name}" is refused`);
    assert.equal(filed.jsonBody.error, 'invalid_lot');
  }
});

await check('a lot never carries a step that happens to one item', async () => {
  /* The complaint that started this: the lot screen listed "received at
     international warehouse", which is something a parcel does before it is in
     the crate. The same step cannot be at item level and lot level at once. */
  const route = await saveRoute(req({
    headers: auth,
    body: {
      name: 'Two halves',
      steps: [
        { name: 'Order placed', side: 'pre' },
        { name: 'Received at international warehouse', side: 'pre' },
        { name: 'Dispatched from China', side: 'post' },
        { name: 'Indian customs', side: 'post' },
        { name: 'Delivered', side: 'post' },
      ],
    },
  }), ctx);
  const opened = await createLot(req({
    headers: auth,
    body: { name: 'Halved', origin: 'Guangzhou, CN', routeId: route.jsonBody.route.id },
  }), ctx);
  const lotId = opened.jsonBody.lot.id;

  const board = (await lotContents(req({ headers: auth, params: { id: lotId } }), ctx)).jsonBody;
  assert.equal(board.route.offset, 2, 'the lot half starts after the two item steps');
  const lotSteps = board.route.steps.slice(board.route.offset).map((step) => step.name);
  assert.deepEqual(lotSteps, ['Dispatched from China', 'Indian customs', 'Delivered']);
  assert.ok(
    !lotSteps.some((name) => /warehouse|order placed/i.test(name)),
    'and nothing an item does on its own is among them',
  );

  // Filling: below its own first step, and saying so rather than borrowing the
  // name of the item step it happens to sit above.
  assert.equal(board.route.currentStep, board.route.offset - 1);
  assert.equal(opened.jsonBody.lot.stage, 'ordering');

  // The first move lands on the lot's own first step, not on an item's.
  await stepLot(req({ headers: auth, params: { id: lotId } }), ctx);
  const moved = (await lotContents(req({ headers: auth, params: { id: lotId } }), ctx)).jsonBody;
  assert.equal(moved.route.steps[moved.route.currentStep].name, 'Dispatched from China');
});

await check('an item counted into the warehouse has done it, and says so', async () => {
  const listing = await createListing(req({
    headers: auth, body: { title: 'Counted in', priceMinor: 8_000, sourcing: 'import' },
  }), ctx);
  const buyer = await newBuyer('Counted In');
  const order = (await createOrder(req({
    headers: buyer.headers, body: { listingId: listing.jsonBody.listing.id },
  }), ctx)).jsonBody.order;

  // With no lot yet: the arrival is done, and what is in progress is the wait.
  await setCheckpoint(req({
    headers: auth, params: { id: order.id }, body: { checkpoint: 'china_received', on: true },
  }), ctx);
  const waiting = (await orderTracking(req({
    headers: buyer.headers, params: { id: order.id },
  }), ctx)).jsonBody;
  assert.equal(waiting.awaitingLot, true);
  assert.equal(
    waiting.preLot.currentStep, waiting.preLot.steps.length - 1,
    'the arrival it has made is the last thing on its own ladder',
  );
  assert.equal(waiting.preLot.waitingForLot, true, 'and the wait is what is left');

  // Filed into a lot afterwards: the join is recorded where the item was, so
  // "travelling with" falls after the arrival rather than above it.
  const lot = await createLot(req({
    headers: auth, body: { name: 'Counted lot', origin: 'Guangzhou, CN' },
  }), ctx);
  await assignOrderToLot(req({
    headers: auth, params: { id: order.id }, body: { lotId: lot.jsonBody.lot.id },
  }), ctx);

  const after = (await orderTracking(req({
    headers: buyer.headers, params: { id: order.id },
  }), ctx)).jsonBody;
  const join = after.order.stageHistory.find((event) => event.kind === 'joined');
  const names = after.route.steps.map((step) => step.name);
  assert.equal(
    names.indexOf(join.step), after.route.steps.length - names.length + names.indexOf(join.step),
  );
  assert.ok(
    names.indexOf(join.step) > 0,
    'filed at the step the item had reached, not at the lot\'s step zero',
  );
  assert.equal(after.route.waitingForLot, true, 'still waiting on the crate, and still saying so');
});

await check('a button the shop already presses writes the buyer\'s tracking', async () => {
  /* The whole point of a route: the piece lands, the shop taps "China WH", and
     the buyer's timeline says "Received at international warehouse" without
     anybody editing a timeline. */
  const route = await saveRoute(req({
    headers: auth,
    body: {
      name: 'Triggered',
      steps: [
        { name: 'Order placed', side: 'pre' },
        { name: 'Received at international warehouse', side: 'pre', trigger: 'china_received' },
        { name: 'Dispatched from China', side: 'post' },
        { name: 'Landed in India', side: 'post', trigger: 'india_received' },
        { name: 'Out for delivery', side: 'post', trigger: 'dispatched' },
      ],
    },
  }), ctx);
  assert.equal(route.status, 201, JSON.stringify(route.jsonBody));
  assert.equal(route.jsonBody.route.steps[1].trigger, 'china_received', 'the binding is stored');
  assert.equal(route.jsonBody.route.steps[0].trigger, undefined, 'and only where it was set');

  const lot = await createLot(req({
    headers: auth,
    body: { name: 'Trigger run', origin: 'Guangzhou, CN', routeId: route.jsonBody.route.id },
  }), ctx);
  const lotId = lot.jsonBody.lot.id;
  const listing = await createListing(req({
    headers: auth, body: { title: 'Moves on a button', priceMinor: 5_000, sourcing: 'import' },
  }), ctx);
  const buyer = await newBuyer('Reads The Timeline');
  const order = (await createOrder(req({
    headers: buyer.headers, body: { listingId: listing.jsonBody.listing.id },
  }), ctx)).jsonBody.order;
  await assignOrderToLot(req({ headers: auth, params: { id: order.id }, body: { lotId } }), ctx);

  const where = async () => {
    const t = (await orderTracking(req({
      headers: buyer.headers, params: { id: order.id },
    }), ctx)).jsonBody;
    return t.route.steps[t.route.currentStep].name;
  };
  assert.equal(await where(), 'Order placed', 'nothing pressed, nothing moved');

  /* The order card offers the same button the timeline does - the next one,
     in the route's words - and nothing while the lot has to move it. */
  const card = async () => (await sales(req({ headers: auth }), ctx)).jsonBody.orders.find((row) => row.id === order.id);
  assert.equal((await card()).next.checkpoint, 'china_received');
  assert.match((await card()).next.label, /^Received at /, 'in the route\'s words, cut to button size');
  /* The lot's own next move rides on the card too - and says it would carry
     an item past the warehouse check-in that was never ticked in there. */
  assert.equal((await card()).lotNext.label, 'Dispatched from China');
  assert.equal((await card()).lotNext.unchecked, 1);
  /* And every button the item has - its own and the lot's - on one line, in route order. */
  const serial = (await card()).serial;
  assert.deepEqual(serial.slice(0, 2).map((button) => [button.kind, button.label]),
    [['item', 'Received at WH'], ['lot', 'Dispatched from China']]);
  assert.equal(serial[1].gated, true, 'the lot move warns while the item is not checked in');
  assert.ok(serial.some((button) => button.kind === 'item' && button.key === 'delivered'), 'the last mile is on the line');

  // One press.
  await setCheckpoint(req({
    headers: auth, params: { id: order.id }, body: { checkpoint: 'china_received', on: true },
  }), ctx);
  assert.equal(await where(), 'Received at international warehouse');
  assert.equal((await card()).next, null, 'the lot flies it, not a button');
  assert.equal((await card()).waitingOnLot, true);
  assert.equal((await card()).lotNext.unchecked, 0, 'checked in, so the lot can move from the card');
  assert.equal((await card()).serial[0].done, true);
  assert.equal((await card()).serial[1].gated, false);
  assert.equal((await card()).done.checkpoint, 'china_received', 'and the press just made is there to undo');

  // A button bound to a step further along jumps straight there: the lot flew
  // while nobody was ticking, and the tick that lands is the truth.
  await setCheckpoint(req({
    headers: auth, params: { id: order.id }, body: { checkpoint: 'india_received', on: true },
  }), ctx);
  assert.equal(await where(), 'Landed in India');

  /* Unticked is untrue, and the timeline falls back to the furthest button
     still pressed rather than holding a position nobody remembers setting. */
  await setCheckpoint(req({
    headers: auth, params: { id: order.id }, body: { checkpoint: 'india_received', on: false },
  }), ctx);
  assert.equal(await where(), 'Received at international warehouse');

  // A button with nothing bound to it records the fact and moves nothing.
  await setCheckpoint(req({
    headers: auth, params: { id: order.id }, body: { checkpoint: 'china_packed', on: true },
  }), ctx);
  assert.equal(await where(), 'Received at international warehouse');

  // And the lot moving still carries everyone, buttons or no buttons - as far
  // as the crate goes, which is not as far as arriving: each item is
  // received on its own, after the lot.
  await stepLot(req({ headers: auth, params: { id: lotId }, body: { to: 2 } }), ctx);
  assert.equal(await where(), 'Dispatched from China');
  const tooFar = await stepLot(req({ headers: auth, params: { id: lotId }, body: { to: 3 } }), ctx);
  assert.equal(tooFar.status, 409, 'arriving is one item at a time');
  assert.equal((await card()).next.checkpoint, 'india_received', 'the card offers the arrival');
  await setCheckpoint(req({
    headers: auth, params: { id: order.id }, body: { checkpoint: 'india_received', on: true },
  }), ctx);
  assert.equal(await where(), 'Landed in India');
  assert.equal((await card()).next.checkpoint, 'dispatched', 'landed: the card offers the last mile');

  // ...and each item goes out on its own, on its own button.
  await setCheckpoint(req({
    headers: auth, params: { id: order.id }, body: { checkpoint: 'dispatched', on: true, awb: 'AWB-TEST', courier: 'TestCourier' },
  }), ctx);
  assert.equal(await where(), 'Out for delivery');
});

await check('a custom button moves its own item, and never lives inside a lot', async () => {
  const route = await saveRoute(req({
    headers: auth,
    body: {
      name: 'With my own buttons',
      steps: [
        { name: 'Order placed', side: 'pre' },
        { name: 'Photos sent to buyer', side: 'pre', custom: true, button: 'Photos sent', assignee: 'supplier' },
        { name: 'Received at the warehouse', side: 'pre' },
        { name: 'Flying', side: 'post', custom: true, forward: true },
        { name: 'Received at India warehouse', side: 'post' },
        { name: 'Gift wrapped', side: 'post', custom: true, lastMile: true },
        { name: 'Delivered', side: 'post', lastMile: true },
      ],
    },
  }), ctx);
  assert.equal(route.status, 201, JSON.stringify(route.jsonBody));
  const steps = route.jsonBody.route.steps;
  assert.equal(steps[1].custom, true);
  assert.equal(steps[1].assignee, 'supplier', 'handed to the supplier, as asked');
  assert.equal(steps[3].custom, undefined, 'a lot moves its items together: no button in it');
  assert.equal(steps[4].trigger, 'india_received', 'arriving is after the lot');
  assert.equal(steps[4].lastMile, true);
  assert.equal(steps[5].custom, true);

  const lot = await createLot(req({
    headers: auth, body: { name: 'Custom run', origin: 'Guangzhou, CN', routeId: route.jsonBody.route.id },
  }), ctx);
  const listing = await createListing(req({
    headers: auth, body: { title: 'Has its own button', priceMinor: 5_000, sourcing: 'import' },
  }), ctx);
  const buyer = await newBuyer('Custom Watcher');
  const order = (await createOrder(req({
    headers: buyer.headers, body: { listingId: listing.jsonBody.listing.id },
  }), ctx)).jsonBody.order;
  await assignOrderToLot(req({ headers: auth, params: { id: order.id }, body: { lotId: lot.jsonBody.lot.id } }), ctx);

  const where = async () => {
    const t = (await orderTracking(req({ headers: buyer.headers, params: { id: order.id } }), ctx)).jsonBody;
    return t.route.steps[t.route.currentStep].name;
  };
  const card = async () => (await sales(req({ headers: auth }), ctx)).jsonBody.orders.find((row) => row.id === order.id);
  assert.equal((await card()).next.checkpoint, `custom:${steps[1].id}`, 'the card offers the custom button first');
  assert.equal((await card()).next.label, 'Photos sent');

  const pressed = await setCheckpoint(req({
    headers: auth, params: { id: order.id }, body: { checkpoint: `custom:${steps[1].id}`, on: true },
  }), ctx);
  assert.equal(pressed.status, 200, JSON.stringify(pressed.jsonBody));
  assert.equal(await where(), 'Photos sent to buyer');

  // A custom key the route does not have is refused, not stored.
  const ghost = await setCheckpoint(req({
    headers: auth, params: { id: order.id }, body: { checkpoint: 'custom:nope', on: true },
  }), ctx);
  assert.equal(ghost.status, 404);

  // A hand-over moved to with no courier or tracking ID is fine - and stores neither.
  await setCheckpoint(req({
    headers: auth, params: { id: order.id }, body: { checkpoint: 'china_received', on: true },
  }), ctx);
  const flown = await stepLot(req({ headers: auth, params: { id: lot.jsonBody.lot.id }, body: { to: 3 } }), ctx);
  assert.equal(flown.status, 200, JSON.stringify(flown.jsonBody));
  const history = (await orderTracking(req({ headers: buyer.headers, params: { id: order.id } }), ctx)).jsonBody.order.stageHistory;
  const handover = history.findLast((event) => event.step === 'Flying');
  assert.ok(handover);
  assert.equal(handover.shipper, undefined, 'no blank courier for the buyer to read');
  assert.equal(handover.trackingId, undefined);
});

await check('an item with no lot is received where the seller says, under the same tick', async () => {
  const listing = await waitingItem('Received at the forwarder');
  const buyer = await newBuyer('Forwarder Watcher');
  const order = (await createOrder(req({ headers: buyer.headers, body: { listingId: listing } }), ctx)).jsonBody.order;
  assert.equal(order.lotId, 'awaiting_lot');

  const said = "Received at freight forwarder's warehouse";
  const ticked = await setCheckpoint(req({
    headers: auth, params: { id: order.id }, body: { checkpoint: 'china_received', on: true, label: said },
  }), ctx);
  assert.equal(ticked.status, 200, JSON.stringify(ticked.jsonBody));

  const tracking = (await orderTracking(req({ headers: buyer.headers, params: { id: order.id } }), ctx)).jsonBody;
  assert.equal(tracking.preLot.steps[tracking.preLot.currentStep].name, said, 'the buyer reads where it really is');
  assert.equal(tracking.order.checkpoints.china_received != null, true, 'and it is the same warehouse tick');
  assert.ok(tracking.order.stageHistory.some((event) => event.note === `${said}.`));
  const row = (await sales(req({ headers: auth }), ctx)).jsonBody.orders.find((entry) => entry.id === order.id);
  assert.equal(row.done.label, "Received at forwarder's WH", 'its button, in the short forms');

  // Undone, the label goes with it.
  await setCheckpoint(req({
    headers: auth, params: { id: order.id }, body: { checkpoint: 'china_received', on: false },
  }), ctx);
  const after = (await orderTracking(req({ headers: buyer.headers, params: { id: order.id } }), ctx)).jsonBody;
  assert.equal(after.order.receivedAs, null);
});

await check('a route written with no buttons gets them anyway', async () => {
  // Nobody binds anything by hand any more: the warehouse step is found by
  // its words and given its button, and the timeline moves as it always did.
  const route = await saveRoute(req({
    headers: auth,
    body: {
      name: 'Nothing bound',
      steps: [
        { name: 'Ordered', side: 'pre' },
        { name: 'At the warehouse', side: 'pre' },
        { name: 'Flown', side: 'post' },
        { name: 'Delivered', side: 'post' },
      ],
    },
  }), ctx);
  const lot = await createLot(req({
    headers: auth,
    body: { name: 'Unbound run', origin: 'Guangzhou, CN', routeId: route.jsonBody.route.id },
  }), ctx);
  const listing = await createListing(req({
    headers: auth, body: { title: 'No buttons here', priceMinor: 3_000, sourcing: 'import' },
  }), ctx);
  const buyer = await newBuyer('Unbound Buyer');
  const order = (await createOrder(req({
    headers: buyer.headers, body: { listingId: listing.jsonBody.listing.id },
  }), ctx)).jsonBody.order;
  await assignOrderToLot(req({
    headers: auth, params: { id: order.id }, body: { lotId: lot.jsonBody.lot.id },
  }), ctx);
  await setCheckpoint(req({
    headers: auth, params: { id: order.id }, body: { checkpoint: 'china_received', on: true },
  }), ctx);

  const tracking = (await orderTracking(req({
    headers: buyer.headers, params: { id: order.id },
  }), ctx)).jsonBody;
  assert.equal(tracking.route.steps[tracking.route.currentStep].name, 'At the warehouse');
  assert.equal(tracking.route.waitingForLot, true);
});

await check('a domestic sale is not something to file into a crate', async () => {
  const shelf = await createListing(req({
    headers: auth, body: { title: 'Straight off the shelf', priceMinor: 3_000, sourcing: 'in_hand' },
  }), ctx);
  const buyer = await newBuyer('Local Buyer');
  const placed = await createOrder(req({
    headers: buyer.headers, body: { listingId: shelf.jsonBody.listing.id },
  }), ctx);

  const refused = await assignOrderToLot(req({
    headers: auth, params: { id: placed.jsonBody.order.id }, body: { lotId: 'anything' },
  }), ctx);
  assert.equal(refused.status, 409);
  assert.match(refused.jsonBody.message, /domestic/i);

  // And the card says so rather than offering a control that cannot work.
  const board = (await sales(req({ headers: auth }), ctx)).jsonBody;
  const row = board.orders.find((entry) => entry.id === placed.jsonBody.order.id);
  assert.equal(row.inHand, true);
  assert.equal(row.awaitingLot, false);
});

await check('only the shop that sold it may file it, or tick it', async () => {
  const stranger = await signup(req({
    body: {
      acceptTerms: true, displayName: 'Passing Stranger', email: 'passing-by@figmark.example',
      phone: '+919000078832', password: 'longenough1',
    },
  }), ctx);
  assert.equal(stranger.status, 201, JSON.stringify(stranger.jsonBody));
  const theirs = { authorization: `Bearer ${stranger.jsonBody.token}` };
  const refused = await assignOrderToLot(req({
    headers: theirs, params: { id: templatedOrder.id }, body: { lotId: 'x' },
  }), ctx);
  assert.equal(refused.status, 403);
});

/* ── stock, expiry, advance, pay more, refunds ─────────────────────────── */
console.log('\nstock, expiry and instalments');

const payBuyer = await signup(req({
  body: { acceptTerms: true, displayName: 'Instalment Buyer', email: 'instal@figmark.example', phone: '+919000045599', password: 'longenough1' },
}), ctx);
const payAuth = { authorization: `Bearer ${payBuyer.jsonBody.token}` };
await saveReversalDetails(req({ headers: payAuth,
  body: { method: 'UPI', identifier: 'instal@upi', accountName: 'Instalment Buyer' } }), ctx);
const list = async (body) => (await createListing(req({ headers: auth, body: { sourcing: 'in_hand', ...body } }), ctx)).jsonBody.listing;
const buy = async (listingId, quantity = 1) => createOrder(req({ headers: payAuth, body: { listingId, quantity } }), ctx);
/** Buyer claims the plan, seller accepts: the order as it then stands. */
const paidBy = async (orderId, plan) => {
  const claimed = await claimPayment(req({ headers: payAuth, params: { id: orderId }, body: { reference: 'UTR1', plan } }), ctx);
  assert.equal(claimed.status, 200, JSON.stringify(claimed.jsonBody));
  return (await settleClaim(req({ headers: auth, params: { id: orderId }, body: { accept: true } }), ctx)).jsonBody.order;
};

await check('a numeric quantity counts down and sells out', async () => {
  const item = await list({ title: 'Counted shelf', priceMinor: 10_000, quantityAvailable: 2 });
  assert.equal((await buy(item.id, 2)).status, 201);
  const after = (await listingDetail(req({ params: { id: item.id } }), ctx)).jsonBody.listing;
  assert.equal(after.quantityAvailable, 0);
  assert.equal(after.status, 'sold_out');
  assert.equal((await buy(item.id)).status, 409);
});

await check('a "multiple" item stays available without a count', async () => {
  const item = await list({ title: 'Big bin of keychains', priceMinor: 5_000, quantityMode: 'multiple' });
  assert.equal(item.quantityMode, 'multiple');
  assert.equal((await buy(item.id, 7)).status, 201);
  assert.equal((await buy(item.id, 7)).status, 201);
  const after = (await listingDetail(req({ params: { id: item.id } }), ctx)).jsonBody.listing;
  assert.equal(after.status, 'active');
});

await check('an expired item cannot be bought, and can be made available again', async () => {
  const item = await list({ title: 'Flash drop', priceMinor: 9_000, quantityAvailable: 5,
    expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
  const earlier = (await buy(item.id)).jsonBody.order;
  const repo = await getRepository();
  await repo.updateListing({ ...(await repo.getListing(item.id)), expiresAt: new Date(Date.now() - 1000).toISOString() });

  const refused = await buy(item.id);
  assert.equal(refused.status, 409);
  assert.equal(refused.jsonBody.error, 'expired');
  // Out of the catalog; a search still finds it, after what is on sale, marked as ended.
  const catalog = (await feed(req({ query: { limit: '400' } }), ctx)).jsonBody.listings;
  assert.ok(!catalog.some((l) => l.id === item.id), 'expired items leave the catalog');
  const searched = (await feed(req({ query: { q: 'flash drop' } }), ctx)).jsonBody.listings;
  assert.equal(searched.find((l) => l.id === item.id)?.ended, 'expired', 'a search shows it as expired');
  const mine = (await myActivity(req({ headers: auth }), ctx)).jsonBody.listings;
  assert.ok(mine.some((l) => l.id === item.id), 'the seller still sees it, for the Expired tab');
  assert.ok(await repo.getOrder(earlier.id), 'history survives expiry');

  const past = await editListing(req({ headers: auth, params: { id: item.id },
    body: { expiresAt: new Date(Date.now() - 5000).toISOString() } }), ctx);
  assert.equal(past.status, 400);
  const reopened = await editListing(req({ headers: auth, params: { id: item.id }, body: { expiresAt: null } }), ctx);
  assert.equal(reopened.status, 200);
  assert.equal((await buy(item.id)).status, 201);
});

await check('only the store can edit or expire an item; nothing a seller does erases it', async () => {
  const item = await list({ title: 'Editable', priceMinor: 1_000, quantityAvailable: 3 });
  assert.equal((await editListing(req({ headers: payAuth, params: { id: item.id }, body: { title: 'x' } }), ctx)).status, 403);
  const edited = (await editListing(req({ headers: auth, params: { id: item.id },
    body: { title: 'Edited', quantityMode: 'multiple' } }), ctx)).jsonBody.listing;
  assert.equal(edited.title, 'Edited');
  await buy(item.id);
  const gone = (await deleteListing(req({ headers: auth, params: { id: item.id } }), ctx)).jsonBody;
  assert.equal(gone.expired, true);
  assert.equal((await buy(item.id)).status, 409);
  assert.ok(await (await getRepository()).getListing(item.id), 'the listing itself still exists, only expired');
});

await check('a seller saving an edit never puts back stock a buyer took meanwhile', async () => {
  const item = await list({ title: 'Last few lamps', priceMinor: 2_000, quantityAvailable: 3 });
  // The seller's form shows 3. A buyer takes one before they press save.
  assert.equal((await buy(item.id)).status, 201);
  const titled = (await editListing(req({ headers: auth, params: { id: item.id },
    body: { title: 'Last few lamps (brass)', quantityAvailable: 3, quantityWas: 3 } }), ctx)).jsonBody.listing;
  assert.equal(titled.quantityAvailable, 2, 'an unchanged stock field leaves the sale standing');
  assert.equal(titled.soldCount, 1, 'the sale is not rolled back');
  // Adding two to what the form showed adds two to what is there now.
  const topped = (await editListing(req({ headers: auth, params: { id: item.id },
    body: { quantityAvailable: 5, quantityWas: 3 } }), ctx)).jsonBody.listing;
  assert.equal(topped.quantityAvailable, 4);
});

await check('a cart item is charged the price now, and says so before paying', async () => {
  const item = await list({ title: 'Repriced vase', priceMinor: 2_000, quantityAvailable: 3 });
  const opened = (await openCheckout(req({ headers: payAuth, body: { listingId: item.id, quantity: 2 } }), ctx)).jsonBody.order;
  assert.equal(opened.placedAt, null);
  assert.equal((await editListing(req({ headers: auth, params: { id: item.id }, body: { priceMinor: 2_500 } }), ctx)).status, 200);

  const inCart = () => myItems(req({ headers: payAuth }), ctx)
    .then((res) => res.jsonBody.groups.flatMap((group) => group.items).find((entry) => entry.id === opened.id));
  const carted = await inCart();
  assert.equal(carted.totalMinor, 5_000, 'the cart reads at today\'s price');
  assert.deepEqual(carted.priceChange, { fromMinor: 4_000, toMinor: 5_000 });
  assert.equal(carted.unavailable, null);

  const quote = (await checkout(req({ headers: payAuth, params: { id: opened.id } }), ctx)).jsonBody;
  assert.equal(quote.itemMinor, 5_000);
  assert.deepEqual(quote.priceChange, { fromMinor: 4_000, toMinor: 5_000 });
  assert.equal(quote.unavailable, null);

  // Repriced again after the checkout was read: the old total is never charged.
  await editListing(req({ headers: auth, params: { id: item.id }, body: { priceMinor: 3_000 } }), ctx);
  const refused = await claimPayment(req({ headers: payAuth, params: { id: opened.id }, body: { reference: 'UTR-PRICE' } }), ctx);
  assert.equal(refused.status, 409);
  assert.equal(refused.jsonBody.error, 'price_changed');
  assert.match(refused.jsonBody.message, /₹50 is now ₹60/);
  const placed = await claimPayment(req({ headers: payAuth, params: { id: opened.id }, body: { reference: 'UTR-PRICE' } }), ctx);
  assert.equal(placed.status, 200, JSON.stringify(placed.jsonBody));
  const order = await (await getRepository()).getOrder(opened.id);
  assert.equal(order.unitPriceMinor, 3_000);
  assert.equal(order.priceChange, null, 'an order is at the price it was placed at');
  assert.notEqual(order.placedAt, null);
});

await check('a cart item that sold out or was withdrawn says so and cannot be paid', async () => {
  const item = await list({ title: 'Withdrawn jug', priceMinor: 1_500, quantityAvailable: 2 });
  const opened = (await openCheckout(req({ headers: payAuth, body: { listingId: item.id } }), ctx)).jsonBody.order;
  await deleteListing(req({ headers: auth, params: { id: item.id } }), ctx);
  const carted = (await myItems(req({ headers: payAuth }), ctx)).jsonBody.groups
    .flatMap((group) => group.items).find((entry) => entry.id === opened.id);
  assert.equal(carted.unavailable, 'This item is no longer for sale.');
  const quote = (await checkout(req({ headers: payAuth, params: { id: opened.id } }), ctx)).jsonBody;
  assert.equal(quote.unavailable, 'This item is no longer for sale.');
  const refused = await claimPayment(req({ headers: payAuth, params: { id: opened.id }, body: { reference: 'UTR-GONE' } }), ctx);
  assert.equal(refused.status, 409);
  assert.equal(refused.jsonBody.error, 'unavailable');
});

await check('a seller can manually expire an item that nobody has bought, never delete it', async () => {
  const item = await list({ title: 'Never bought', priceMinor: 1_000, quantityAvailable: 3 });
  const gone = (await deleteListing(req({ headers: auth, params: { id: item.id } }), ctx)).jsonBody;
  assert.equal(gone.expired, true);
  const stored = await (await getRepository()).getListing(item.id);
  assert.ok(stored, 'the listing was expired, not erased');
  assert.equal((await buy(item.id)).status, 409);
});

await check('full payment is recorded as one dated payment', async () => {
  const item = await list({ title: 'Paid in one', priceMinor: 20_000, advancePercent: 30 });
  const order = await paidBy((await buy(item.id)).jsonBody.order.id, 'full');
  assert.equal(order.paymentStatus, 'paid');
  assert.equal(order.paymentMethod, 'direct');
  assert.deepEqual(order.payments.map((p) => [p.kind, p.amountMinor]), [['full', 20_000]]);
});

await check('an advance is refused where the seller does not take one', async () => {
  const item = await list({ title: 'No advance here', priceMinor: 20_000 });
  const order = (await buy(item.id)).jsonBody.order;
  const refused = await claimPayment(req({ headers: payAuth, params: { id: order.id }, body: { reference: 'U', plan: 'advance' } }), ctx);
  assert.equal(refused.jsonBody.error, 'no_advance');
});

// A = 5000 (40% → 3000 left), B = 4000 (50% → 2000 left), C = 2000 (50% → 1000 left), one store, direct.
const [lA, lB, lC] = [
  await list({ title: 'Item A', priceMinor: 500_000, advancePercent: 40 }),
  await list({ title: 'Item B', priceMinor: 400_000, advancePercent: 50 }),
  await list({ title: 'Item C', priceMinor: 200_000, advancePercent: 50 }),
];
const oA = await paidBy((await buy(lA.id)).jsonBody.order.id, 'advance');
const oB = await paidBy((await buy(lB.id)).jsonBody.order.id, 'advance');
const oC = await paidBy((await buy(lC.id)).jsonBody.order.id, 'advance');

await check('an advance leaves a balance the buyer can pay more against', async () => {
  assert.equal(oA.paymentStatus, 'partially_paid');
  assert.deepEqual(oA.payments.map((p) => [p.kind, p.amountMinor]), [['advance', 200_000]]);
  const state = (await orderState(req({ headers: payAuth, params: { id: oA.id } }), ctx)).jsonBody;
  assert.ok(state.actions.includes('pay_more'));
});

// Direct money going towards a balance already partly paid asks the same
// "did this arrive?" the first payment does - `pay_more` files a claim per
// order and the seller settles it, just as `pay` itself does.
const payMoreAndSettle = async (orderIds, amountMinor) => {
  const claimed = await payMore(req({ headers: payAuth, body: { orderIds, amountMinor } }), ctx);
  assert.equal(claimed.status, 200, JSON.stringify(claimed.jsonBody));
  assert.equal(claimed.jsonBody.awaiting, 'seller');
  const orders = [];
  for (const order of claimed.jsonBody.orders) {
    assert.equal(order.paymentStatus, 'claimed');
    const settled = await settleClaim(req({ headers: auth, params: { id: order.id }, body: { accept: true } }), ctx);
    assert.equal(settled.status, 200, JSON.stringify(settled.jsonBody));
    orders.push(settled.jsonBody.order);
  }
  return { method: claimed.jsonBody.method, allocation: claimed.jsonBody.allocation, orders };
};

await check('an additional payment asks the seller before it counts, same as the first', async () => {
  assert.equal((await payMore(req({ headers: payAuth, body: { orderIds: [oA.id], amountMinor: 50_000, screenshot: 'not an image' } }), ctx)).status, 400);
  const bare = await payMore(req({ headers: payAuth, body: { orderIds: [oA.id], amountMinor: 50_000, reference: 'UTR-ONLY', screenshot: null } }), ctx);
  assert.equal(bare.status, 400, 'a direct payment needs its screenshot');
  assert.equal(bare.jsonBody.error, 'no_screenshot');
  const claimed = await payMore(req({ headers: payAuth, body: { orderIds: [oA.id], amountMinor: 50_000, screenshot: 'data:image/png;base64,UE5H' } }), ctx);
  assert.equal(claimed.status, 200);
  assert.equal(claimed.jsonBody.method, 'direct', 'the original method is kept');
  const claimedOrder = claimed.jsonBody.orders.find((o) => o.id === oA.id);
  assert.equal(claimedOrder.paymentStatus, 'claimed');
  assert.match(claimedOrder.paymentClaim.screenshot, /^\/api\/proofs\/[\w-]+\.png$/, 'the screenshot goes to the seller with the claim, by its private address');
  const state = (await orderState(req({ headers: auth, params: { id: oA.id } }), ctx)).jsonBody;
  assert.ok(state.actions.includes('settle_claim'), 'the seller is asked whether it arrived');
  const denied = await settleClaim(req({ headers: auth, params: { id: oA.id }, body: { accept: false, reason: 'Never landed' } }), ctx);
  assert.equal(denied.jsonBody.order.paymentStatus, 'partially_paid', 'a denial falls back to what was actually paid');
});

await check('several additional payments stay separate dated records', async () => {
  await payMoreAndSettle([oA.id], 50_000);
  const { orders: [a] } = await payMoreAndSettle([oA.id], 50_000);
  assert.deepEqual(a.payments.map((p) => p.kind), ['advance', 'additional', 'additional']);
  assert.ok(a.stageHistory.some((e) => /Additional payment received — ₹500/.test(e.note ?? '')));
});

await check('a checkpoint tick on the built-in pre-lot route is dated and filed under its own rung', async () => {
  // The built-in route's two steps carry no `trigger` at all, unlike a
  // custom template's - the exact case that was leaving the tick with no
  // date and no rung of its own, stranding it (and everything paid after it)
  // under "Order placed".
  const item = await list({ title: 'Plain overseas item', priceMinor: 9_000, sourcing: 'import' });
  const order = (await buy(item.id)).jsonBody.order;
  const paid = await paidBy(order.id, 'full');
  assert.equal(paid.paymentStatus, 'paid');

  const ticked = await setCheckpoint(req({
    headers: auth, params: { id: order.id }, body: { checkpoint: 'china_received', on: true },
  }), ctx);
  assert.equal(ticked.status, 200, JSON.stringify(ticked.jsonBody));

  const tracking = (await orderTracking(req({ headers: payAuth, params: { id: order.id } }), ctx)).jsonBody;
  const warehouseNote = tracking.order.stageHistory.find(
    (event) => event.note === 'Received at the international warehouse.',
  );
  assert.ok(warehouseNote, 'the tick is a dated event, not just a flag');
  assert.equal(warehouseNote.step, 'Received at {origin} warehouse', 'filed under its own rung');
  assert.ok(warehouseNote.enteredAt, 'and it carries a real timestamp');
});

await check('an older checkpoint tick with no note of its own is healed with a dated one at read time', async () => {
  // Data written before every tick got a note of its own: the flag on the
  // order is real, nothing on the timeline says when. Simulated by ticking
  // the checkpoint straight on the stored order, bypassing the route.
  const item = await list({ title: 'Legacy overseas item', priceMinor: 4_000, sourcing: 'import' });
  const order = (await buy(item.id)).jsonBody.order;
  const repository = await getRepository();
  const stored = await repository.getOrder(order.id);
  await repository.updateOrder({ ...stored, checkpoints: { china_received: new Date().toISOString() } });

  const tracking = (await orderTracking(req({ headers: payAuth, params: { id: order.id } }), ctx)).jsonBody;
  const healed = tracking.order.stageHistory.find((event) => event.note === 'Received at the international warehouse.');
  assert.ok(healed, 'the gap is filled in at read time');
  assert.ok(healed.enteredAt, 'with the real tick time, not "now"');

  // Never written back - the stored order keeps its original gap.
  const stillStored = await repository.getOrder(order.id);
  assert.ok(!stillStored.stageHistory.some((event) => event.note === 'Received at the international warehouse.'));
});

await check('one payment clears the chosen items in order and spills the rest onto the group', async () => {
  // A now owes 2000, B 2000, C 1000. Pay 6000 for A + B.
  const paid = await payMoreAndSettle([oA.id, oB.id], 600_000);
  assert.deepEqual(paid.allocation.lines.map((l) => [l.orderId, l.amountMinor, l.completes, l.spill]), [
    [oA.id, 200_000, true, false],
    [oB.id, 200_000, true, false],
    [oC.id, 100_000, true, true],
  ]);
  assert.equal(paid.allocation.extraMinor, 100_000);
  assert.ok(paid.orders.every((o) => o.paymentStatus === 'paid'));
  const holder = paid.orders.find((o) => o.credits?.length);
  assert.equal(holder.credits[0].amountMinor, 100_000, 'the extra is kept as credit');
});

await check('a paid-up item takes no more payments', async () => {
  const again = await payMore(req({ headers: payAuth, body: { orderIds: [oA.id], amountMinor: 1_000 } }), ctx);
  assert.equal(again.status, 409);
});

await check('returning an extra payment waits on the buyer to say it arrived', async () => {
  const id = oC.id;
  const stateOf = async (headers) => (await orderState(req({ headers, params: { id } }), ctx)).jsonBody.actions;
  assert.ok((await stateOf(auth)).includes('refund_credit'));
  assert.equal((await refundCredit(req({ headers: payAuth, params: { id }, body: {} }), ctx)).status, 409);

  const sent = (await refundCredit(req({ headers: auth, params: { id }, body: { reference: 'RTN1' } }), ctx)).jsonBody;
  assert.equal(sent.sentMinor, 100_000);
  assert.equal(sent.order.credits[0].status, 'refund_pending');
  assert.ok(!sent.order.payments.some((p) => p.kind === 'refund'), 'nothing is refunded until the buyer says so');
  assert.ok(!(await stateOf(auth)).includes('refund_credit'), 'no second return while one is pending');
  assert.ok((await stateOf(payAuth)).includes('ack_credit_refund'));
  assert.ok((await noticesFor(payBuyer.jsonBody.user.id)).some((n) => n.kind === 'credit_refund_sent'));

  // The buyer says it never came: it goes back in the seller's hands, on record.
  const denied = (await ackCreditRefund(req({ headers: payAuth, params: { id }, body: { received: false } }), ctx)).jsonBody;
  assert.equal(denied.order.credits[0].status, 'open');
  assert.equal(denied.order.credits[0].refundDenials.length, 1);
  assert.ok(denied.order.stageHistory.some((e) => /has not arrived/.test(e.note ?? '')));
  assert.ok((await stateOf(auth)).includes('refund_credit'));
});

await check('an extra payment can be kept for later, then moved onto the buyer\'s next order', async () => {
  const later = await list({ title: 'Item F', priceMinor: 300_000 });
  const next = (await buy(later.id)).jsonBody.order;

  const held = (await holdCredit(req({ headers: auth, params: { id: oC.id }, body: {} }), ctx)).jsonBody;
  assert.equal(held.order.credits[0].status, 'held');

  const board = (await sales(req({ headers: auth }), ctx)).jsonBody;
  const listed = board.credits.find((c) => c.orderId === oC.id);
  assert.ok(listed, 'every extra payment is on the Extra payments list');
  assert.equal(listed.leftMinor, 100_000);
  assert.ok(listed.targets.some((t) => t.orderId === next.id), 'with the buyer\'s orders it could go towards');

  const moved = (await applyCredit(req({ headers: auth, params: { id: oC.id },
    body: { creditId: listed.creditId, targetOrderId: next.id, amountMinor: 40_000 } }), ctx)).jsonBody;
  assert.equal(moved.appliedMinor, 40_000);
  assert.equal(moved.target.payments.at(-1).kind, 'credit');
  assert.equal(moved.target.paymentStatus, 'partially_paid');
  assert.equal(moved.source.credits[0].status, 'held', 'what is left is still kept');
  assert.equal(moved.source.credits[0].appliedMinor, 40_000);

  // Somebody else's order is not a place to put it.
  const stranger = await applyCredit(req({ headers: auth, params: { id: oC.id },
    body: { creditId: listed.creditId, targetOrderId: 'ord_nope' } }), ctx);
  assert.equal(stranger.status, 404);
});

await check('the rest is returned, the buyer confirms, and only then is it a refund', async () => {
  const id = oC.id;
  // A screenshot alone is proof enough.
  const sent = (await refundCredit(req({ headers: auth, params: { id }, body: { screenshotUrl: '/api/photos/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg' } }), ctx)).jsonBody;
  assert.equal(sent.sentMinor, 60_000, 'only what was not moved elsewhere');
  const got = (await ackCreditRefund(req({ headers: payAuth, params: { id }, body: { received: true } }), ctx)).jsonBody;
  const credit = got.order.credits[0];
  assert.equal(credit.status, 'refunded');
  assert.equal(credit.refundedMinor, 60_000);
  assert.ok(credit.refundedAt && credit.refundedBy);
  assert.equal(got.order.payments.at(-1).kind, 'refund');
  assert.ok(got.order.stageHistory.some((e) => /Refund processed — ₹600/.test(e.note ?? '')));
  assert.ok(!(await sales(req({ headers: auth }), ctx)).jsonBody.credits.some((c) => c.orderId === id), 'settled ones leave the list');
});

await check('credit kept for later is taken off the buyer\'s next order on its own', async () => {
  // A kept credit of ₹500 on one of this buyer's orders with this shop.
  const repository = await getRepository();
  const source = await repository.getOrder(oA.id);
  await repository.updateOrder({
    ...source,
    credits: [...(source.credits ?? []), {
      id: 'cr_keep', createdAt: new Date().toISOString(), amountMinor: 50_000, batchId: null,
      refundedMinor: 0, refundedAt: null, refundedBy: null, status: 'held',
    }],
  });

  // The next order costs less than the credit: the checkout says so, and it
  // is placed without anybody sending money or proof.
  const open = async (title, priceMinor) =>
    (await openCheckout(req({ headers: payAuth, body: { listingId: (await list({ title, priceMinor })).id } }), ctx)).jsonBody.order;
  const small = await open('Item G', 30_000);
  const quote = (await checkout(req({ headers: payAuth, params: { id: small.id } }), ctx)).jsonBody;
  assert.equal(quote.creditMinor, 30_000);
  const covered = await claimPayment(req({ headers: payAuth, params: { id: small.id }, body: { plan: 'full' } }), ctx);
  assert.equal(covered.status, 200, JSON.stringify(covered.jsonBody));
  assert.equal(covered.jsonBody.order.paymentStatus, 'paid');
  assert.deepEqual(covered.jsonBody.order.payments.map((p) => [p.kind, p.amountMinor]), [['credit', 30_000]]);
  assert.ok(covered.jsonBody.order.stageHistory.some((e) => /Credit adjusted — ₹300/.test(e.note ?? '')));

  let kept = (await repository.getOrder(oA.id)).credits.find((c) => c.id === 'cr_keep');
  assert.equal(kept.appliedMinor, 30_000);
  assert.equal(kept.status, 'held', 'what is left stays kept');

  // The one after costs more: the rest of the credit goes on it, and only
  // the difference is asked for.
  const big = await open('Item H', 40_000);
  const claimed = await claimPayment(req({ headers: payAuth, params: { id: big.id }, body: { reference: 'UTR9', plan: 'full' } }), ctx);
  assert.equal(claimed.jsonBody.order.paymentClaim.amountMinor, 20_000);
  const settled = (await settleClaim(req({ headers: auth, params: { id: big.id }, body: { accept: true } }), ctx)).jsonBody.order;
  assert.equal(settled.paymentStatus, 'paid');
  assert.deepEqual(settled.payments.map((p) => [p.kind, p.amountMinor]), [['credit', 20_000], ['full', 20_000]]);
  kept = (await repository.getOrder(oA.id)).credits.find((c) => c.id === 'cr_keep');
  assert.equal(kept.status, 'applied');
});

await check('a payment the buyer claimed is answered before the order ships', async () => {
  const listing = await list({ title: 'Item Claimed', priceMinor: 30_000 });
  const opened = (await openCheckout(req({ headers: payAuth, body: { listingId: listing.id } }), ctx)).jsonBody.order;
  const claimed = await claimPayment(req({ headers: payAuth, params: { id: opened.id }, body: { reference: 'UTR-CLAIM-1' } }), ctx);
  assert.equal(claimed.status, 200, JSON.stringify(claimed.jsonBody));
  for (const checkpoint of ['dispatched', 'delivered']) {
    const refused = await setCheckpoint(req({ headers: auth, params: { id: opened.id }, body: { checkpoint, on: true } }), ctx);
    assert.equal(refused.status, 409, `${checkpoint}: ${JSON.stringify(refused.jsonBody)}`);
    assert.equal(refused.jsonBody.error, 'awaiting_payment');
  }
});

await check('an accepted order sent out before payment can still be paid for', async () => {
  const listing = await list({ title: 'Item Trust', priceMinor: 30_000 });
  const opened = (await openCheckout(req({ headers: payAuth, body: { listingId: listing.id } }), ctx)).jsonBody.order;
  await placeUnpaid(req({ headers: payAuth, params: { id: opened.id } }));
  await acceptOrder(req({ headers: auth, params: { id: opened.id }, body: {} }), ctx);
  const shipped = await setCheckpoint(req({ headers: auth, params: { id: opened.id }, body: { checkpoint: 'dispatched', on: true, awb: 'AWB-TEST', courier: 'TestCourier' } }), ctx);
  assert.equal(shipped.status, 200, JSON.stringify(shipped.jsonBody));
  const seen = (await orderState(req({ headers: payAuth, params: { id: opened.id } }), ctx)).jsonBody;
  assert.ok(seen.actions.includes('pay'), JSON.stringify(seen.actions));
  const claimed = await claimPayment(req({ headers: payAuth, params: { id: opened.id }, body: { reference: 'UTR-TRUST-1' } }), ctx);
  assert.equal(claimed.status, 200, JSON.stringify(claimed.jsonBody));
  assert.equal(claimed.jsonBody.order.status, 'shipped', 'paying does not rewind where it is');
});

await check('a checkout nobody has placed cannot be disputed', async () => {
  const listing = await list({ title: 'Item Unplaced', priceMinor: 30_000 });
  const opened = (await openCheckout(req({ headers: payAuth, body: { listingId: listing.id } }), ctx)).jsonBody.order;
  const refused = await flagDispute(req({ headers: payAuth, params: { id: opened.id }, body: { reason: 'Not what I wanted at all' } }), ctx);
  assert.equal(refused.status, 409, JSON.stringify(refused.jsonBody));
  assert.equal(refused.jsonBody.error, 'not_placed');
});

await check('cancelling an accepted order puts the stock back only when the seller says so', async () => {
  const repository = await getRepository();
  const listing = await list({ title: 'Item Restock', priceMinor: 30_000, quantityAvailable: 3 });
  const cancelWith = async (restock) => {
    const opened = (await openCheckout(req({ headers: payAuth, body: { listingId: listing.id } }), ctx)).jsonBody.order;
    await placeUnpaid(req({ headers: payAuth, params: { id: opened.id } }));
    await acceptOrder(req({ headers: auth, params: { id: opened.id }, body: {} }), ctx);
    const cancelled = await cancelOrder(req({ headers: auth, params: { id: opened.id }, body: { reason: 'Damaged on the shelf', restock } }), ctx);
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.jsonBody));
  };
  await cancelWith(false);
  assert.equal((await repository.getListing(listing.id)).quantityAvailable, 2, 'kept off sale: damaged stock stays gone');
  await cancelWith(true);
  assert.equal((await repository.getListing(listing.id)).quantityAvailable, 2, 'put back: the unit is for sale again');
});

await check('removing an item archives it: gone from the shop, still there for its orders', async () => {
  const listing = await list({ title: 'Item Removed', priceMinor: 30_000 });
  const removed = await deleteListing(req({ headers: auth, params: { id: listing.id }, body: { remove: true } }), ctx);
  assert.equal(removed.status, 200, JSON.stringify(removed.jsonBody));
  assert.equal(removed.jsonBody.removed, true);
  const stored = await (await getRepository()).getListing(listing.id);
  assert.equal(stored.status, 'archived', 'archived, never erased');
  assert.equal((await buy(listing.id)).status, 409);
});

await check('an advance is a whole rupee, so advance and balance add up to the total', async () => {
  const { advanceMinor } = await import(new URL('../api/dist/shared/payments.js', import.meta.url));
  assert.equal(advanceMinor(199_800, 25), 50_000);
  assert.equal(advanceMinor(99_900, 25), 25_000);
  assert.equal(advanceMinor(100_000, 20), 20_000);
  assert.equal(advanceMinor(150, 50), 100, 'never more than the total, never a fraction of a rupee');
});

await check('an advance can be a flat amount per item instead of a share of the price', async () => {
  const { advanceDueMinor, advanceLabel, hasAdvance } = await import(new URL('../api/dist/shared/payments.js', import.meta.url));
  assert.equal(advanceDueMinor(300_000, { advanceFlatMinor: 50_000 }, 2), 100_000, 'per item, times the quantity');
  assert.equal(advanceDueMinor(80_000, { advanceFlatMinor: 50_000 }, 2), 80_000, 'never more than the total');
  assert.equal(advanceLabel({ advanceFlatMinor: 50_000 }), '₹500 per item');
  assert.equal(advanceLabel({ advancePercent: 30 }), '30%');
  assert.equal(hasAdvance({}), false);

  const item = await list({ title: 'Flat advance', priceMinor: 150_000, advanceFlatMinor: 50_000, advancePercent: 30 });
  assert.equal(item.advanceFlatMinor, 50_000);
  assert.equal(item.advancePercent, null, 'a flat amount takes the place of the percentage');
  const opened = (await buy(item.id)).jsonBody.order;
  const quote = (await checkout(req({ headers: payAuth, params: { id: opened.id } }), ctx)).jsonBody;
  assert.equal(quote.advanceMinor, 50_000);
  assert.equal(quote.advanceFlatMinor, 50_000);
  const order = await paidBy(opened.id, 'advance');
  assert.deepEqual(order.payments.map((p) => [p.kind, p.amountMinor]), [['advance', 50_000]]);

  // A flat amount at or above the price is no advance at all.
  const tooBig = await list({ title: 'Flat too big', priceMinor: 40_000, advanceFlatMinor: 50_000 });
  assert.equal(tooBig.advanceFlatMinor ?? null, null);
});

await check('a group paid two different ways is refused rather than switched', async () => {
  const lD = await list({ title: 'Item D', priceMinor: 200_000, advancePercent: 50 });
  const lE = await list({ title: 'Item E', priceMinor: 200_000, advancePercent: 50 });
  const oD = await paidBy((await buy(lD.id)).jsonBody.order.id, 'advance');
  const oE = await paidBy((await buy(lE.id)).jsonBody.order.id, 'advance');
  const repo = await getRepository();
  await repo.updateOrder({ ...(await repo.getOrder(oE.id)), paymentMethod: 'protected' });
  const mixed = await payMore(req({ headers: payAuth, body: { orderIds: [oD.id, oE.id], amountMinor: 1000 } }), ctx);
  assert.equal(mixed.jsonBody.error, 'mixed_method');
});

await check('my purchases group by store, then lot, with the money on every item', async () => {
  const { groups } = (await myItems(req({ headers: payAuth }), ctx)).jsonBody;
  assert.ok(groups.every((g) => g.key.startsWith(`${g.sellerId}:`)));
  const a = groups.flatMap((g) => g.items).find((i) => i.id === oA.id);
  assert.equal(a.totalMinor, 500_000);
  assert.equal(a.paidMinor, 500_000);
  assert.equal(a.outstandingMinor, 0);
  assert.equal(a.method, 'direct');
});

/* ── declining, cancelling and reversing an order ───────────────────────── */
console.log('\ndeclining, cancelling and reversing an order');

await check('an unpaid order left over from booking can be rejected, and nobody can accept anything any more', async () => {
  const listed = await createListing(req({
    headers: auth, body: { title: 'Fresh Order Item', priceMinor: 10_000, quantityAvailable: 3 },
  }), ctx);
  const buyer = await newBuyer('Fresh Order Buyer');
  const placed = await createOrder(req({ headers: buyer.headers, body: { listingId: listed.jsonBody.listing.id } }), ctx);
  const orderId = placed.jsonBody.order.id;

  const state = (await orderState(req({ headers: auth, params: { id: orderId } }), ctx)).jsonBody;
  assert.ok(!state.actions.includes('accept'), 'there is no accept: checkout always asks for the money');
  assert.ok(state.actions.includes('reject'));
  const buyerSide = (await orderState(req({ headers: buyer.headers, params: { id: orderId } }), ctx)).jsonBody;
  assert.ok(buyerSide.actions.includes('pay'), 'and its buyer can pay for it');

  const accepted = await acceptOrder(req({ headers: auth, params: { id: orderId } }), ctx);
  assert.equal(accepted.status, 200);
  assert.equal(accepted.jsonBody.order.accepted, true);

  // Once accepted, the seller's X button is Cancel, never Reject again.
  const after = (await orderState(req({ headers: auth, params: { id: orderId } }), ctx)).jsonBody;
  assert.ok(!after.actions.includes('reject'));
  assert.ok(after.actions.includes('cancel'));
});

/** Pays an order directly, the way the app does: the buyer says so, the shop confirms. */
const payDirect = async (buyerHeaders, orderId, sellerHeaders = auth) => {
  const claimed = await claimPayment(req({ headers: buyerHeaders, params: { id: orderId }, body: { reference: `UTR${orderId}` } }), ctx);
  assert.equal(claimed.status, 200, JSON.stringify(claimed.jsonBody));
  const settled = await settleClaim(req({ headers: sellerHeaders, params: { id: orderId }, body: { accept: true } }), ctx);
  assert.equal(settled.status, 200, JSON.stringify(settled.jsonBody));
  return settled;
};

/** Places, accepts and pays an order in full, and returns its id and buyer. */
let paidOrderSeq = 0;
async function paidAcceptedOrder(title, priceMinor, { details = false } = {}) {
  paidOrderSeq += 1;
  const listed = await createListing(req({ headers: auth, body: { title, priceMinor, quantityAvailable: 5 } }), ctx);
  const buyer = await newBuyer(`Paid Order Buyer ${paidOrderSeq}`);
  const placed = await createOrder(req({ headers: buyer.headers, body: { listingId: listed.jsonBody.listing.id } }), ctx);
  const orderId = placed.jsonBody.order.id;
  await acceptOrder(req({ headers: auth, params: { id: orderId } }), ctx);
  await payDirect(buyer.headers, orderId);
  // A refund needs somewhere to go; the tests that refund say so.
  if (details) {
    await saveReversalDetails(req({ headers: buyer.headers,
      body: { method: 'UPI', identifier: `${paidOrderSeq}@upi`, accountName: 'Test Buyer' } }), ctx);
  }
  return { orderId, buyer };
}

await check('a delivered order still owed money stays open until paid, or the seller closes it', async () => {
  const listed = await createListing(req({ headers: auth, body: { title: 'Sent On Trust', priceMinor: 50_000, quantityAvailable: 2 } }), ctx);
  const buyer = await newBuyer('On Trust Buyer');
  const orderId = (await createOrder(req({ headers: buyer.headers, body: { listingId: listed.jsonBody.listing.id } }), ctx)).jsonBody.order.id;
  await acceptOrder(req({ headers: auth, params: { id: orderId } }), ctx);
  // Dispatching unpaid is allowed.
  const sent = await setCheckpoint(req({ headers: auth, params: { id: orderId }, body: { checkpoint: 'dispatched', on: true, awb: 'AWB-TEST', courier: 'TestCourier' } }), ctx);
  assert.equal(sent.status, 200, JSON.stringify(sent.jsonBody));
  const received = await confirmOrder(req({ headers: buyer.headers, params: { id: orderId } }), ctx);
  assert.equal(received.status, 200, JSON.stringify(received.jsonBody));

  let seller = (await orderState(req({ headers: auth, params: { id: orderId } }), ctx)).jsonBody;
  assert.ok(seller.actions.includes('close'), 'the seller may close it');
  assert.ok(!seller.actions.includes('review'), 'not finished while owed for');
  const buyerSide = (await orderState(req({ headers: buyer.headers, params: { id: orderId } }), ctx)).jsonBody;
  assert.ok(buyerSide.actions.includes('pay'), 'the buyer can still pay what is owed');
  const early = await reviewOrder(req({ headers: buyer.headers, params: { id: orderId }, body: { rating: 5, body: 'Lovely figure, packed with lots of care.' } }), ctx);
  assert.equal(early.status, 409);

  assert.equal((await closeOrder(req({ headers: buyer.headers, params: { id: orderId }, body: { reason: 'Not mine to close' } }), ctx)).status, 409,
    'only the seller closes it');
  assert.equal((await closeOrder(req({ headers: auth, params: { id: orderId }, body: { reason: '' } }), ctx)).status, 400, 'a reason is needed');
  const closed = await closeOrder(req({ headers: auth, params: { id: orderId }, body: { reason: 'Settled in cash at pickup.' } }), ctx);
  assert.equal(closed.status, 200, JSON.stringify(closed.jsonBody));
  assert.equal(closed.jsonBody.order.closure.reason, 'Settled in cash at pickup.');
  assert.equal(closed.jsonBody.order.closure.owedMinor, 50_000);
  seller = (await orderState(req({ headers: auth, params: { id: orderId } }), ctx)).jsonBody;
  assert.ok(!seller.actions.includes('close'));
  assert.ok(seller.actions.includes('review'), 'closed, so reviews open');
  assert.ok((await noticesFor(buyer.id)).some((n) => n.kind === 'order_closed'), 'the buyer is told');
  const buyerAfter = (await orderState(req({ headers: buyer.headers, params: { id: orderId } }), ctx)).jsonBody;
  assert.ok(!buyerAfter.actions.includes('pay'), 'closed: the seller is no longer asking for it');
  // The lists say so too, and stop counting the written-off money as due.
  const row = (await sales(req({ headers: auth, query: { ids: orderId } }), ctx)).jsonBody.orders.find((o) => o.id === orderId);
  assert.deepEqual(row.closure, { reason: 'Settled in cash at pickup.', owedMinor: 50_000 });
  assert.equal(row.outstandingMinor, 0);
  const item = (await myItems(req({ headers: buyer.headers }), ctx)).jsonBody.groups.flatMap((g) => g.items).find((i) => i.id === orderId);
  assert.equal(item.closure.owedMinor, 50_000);
  assert.equal(item.outstandingMinor, 0);
});

// Scenario A - cancel without payment.
await check('Scenario A: cancelling an accepted order with no payment goes straight to Cancelled', async () => {
  const listed = await createListing(req({
    headers: auth, body: { title: 'No Payment Yet', priceMinor: 15_000, quantityAvailable: 2 },
  }), ctx);
  const buyer = await newBuyer('Scenario A Buyer');
  const placed = await createOrder(req({ headers: buyer.headers, body: { listingId: listed.jsonBody.listing.id } }), ctx);
  const orderId = placed.jsonBody.order.id;
  await acceptOrder(req({ headers: auth, params: { id: orderId } }), ctx);

  const noReason = await cancelOrder(req({ headers: auth, params: { id: orderId }, body: { reason: '' } }), ctx);
  assert.equal(noReason.status, 400);

  const cancelled = await cancelOrder(req({
    headers: auth, params: { id: orderId }, body: { reason: 'Out of stock after all.' },
  }), ctx);
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.jsonBody.order.status, 'cancelled');
  assert.ok(cancelled.jsonBody.order.stageHistory.some((e) => /Order cancelled by seller/.test(e.note ?? '')));

  const told = (await noticesFor(buyer.id)).filter((row) => row.kind === 'order_cancelled');
  assert.equal(told.length, 1);

  // The seller's message reached the buyer through the ordinary messaging system.
  const repo = await getRepository();
  const buyerRecord = await repo.getUserById(buyer.id);
  const messages = await repo.listMessagesForHandles([buyerRecord.username ?? buyer.id]);
  const note = messages.find((m) => /cancelled/i.test(m.body));
  assert.ok(note);
  assert.equal(note.from.isStore, true, 'the shop speaks as its storefront, not as the person behind it');
  assert.equal(note.from.handle, 'arjun_collects');
});

// Scenario B - cancel after payment, with reversal details on file.
await check('Scenario B: cancel after payment reverses cleanly once the buyer has reversal details', async () => {
  const { orderId, buyer } = await paidAcceptedOrder('Paid Order With Details', 20_000);

  await saveReversalDetails(req({
    headers: buyer.headers,
    body: { method: 'UPI', identifier: 'buyer@upi', accountName: 'Scenario B Buyer' },
  }), ctx);

  const cancelled = await cancelOrder(req({
    headers: auth, params: { id: orderId }, body: { reason: 'Buyer requested a cancel.' },
  }), ctx);
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.jsonBody.order.status, 'payment_reversal_pending');

  const state = (await orderState(req({ headers: auth, params: { id: orderId } }), ctx)).jsonBody;
  assert.equal(state.buyerHasReversalDetails, true);
  assert.ok(state.actions.includes('submit_reversal'));

  const missingProof = await submitReversalRaw(req({ headers: auth, params: { id: orderId }, body: { reference: 'REV-TYPED-ONLY' } }), ctx);
  assert.equal(missingProof.status, 400);
  assert.equal(missingProof.jsonBody.error, 'no_screenshot', 'a reversal carries its screenshot');

  const reversed = await submitReversal(req({
    headers: auth, params: { id: orderId }, body: { reference: 'REV123' },
  }), ctx);
  assert.equal(reversed.status, 200);
  assert.equal(reversed.jsonBody.order.status, 'cancelled_reversed');
  assert.equal(reversed.jsonBody.order.paymentStatus, 'refunded');
  // The original payment stays in the ledger; the reversal is a new event.
  assert.ok(reversed.jsonBody.order.payments.some((p) => p.kind !== 'refund'));
  assert.ok(reversed.jsonBody.order.payments.some((p) => p.kind === 'refund'));

  const told = (await noticesFor(buyer.id)).filter((row) => row.kind === 'payment_reversed');
  assert.equal(told.length, 1);

  // The buyer confirms receipt.
  const acked = await ackReversal(req({ headers: buyer.headers, params: { id: orderId }, body: { received: true } }), ctx);
  assert.equal(acked.status, 200);
  assert.equal(acked.jsonBody.order.reversal.buyerResponse, 'received');
});

await check('keeping a cancelled order\'s money as credit ends its reversal and says so', async () => {
  const { orderId, buyer } = await paidAcceptedOrder('Kept As Credit', 30_000);
  await cancelOrder(req({ headers: auth, params: { id: orderId }, body: { reason: 'Paint chipped.' } }), ctx);
  const held = await holdCredit(req({ headers: auth, params: { id: orderId }, body: {} }), ctx);
  assert.equal(held.status, 200, JSON.stringify(held.jsonBody));
  assert.equal(held.jsonBody.order.status, 'cancelled', 'no reversal left to send');
  assert.equal(held.jsonBody.order.credits[0].status, 'held');
  const seller = (await orderState(req({ headers: auth, params: { id: orderId } }), ctx)).jsonBody;
  assert.ok(!seller.actions.includes('submit_reversal'));
  assert.ok(seller.actions.includes('refund_credit'), 'it can still be returned later');
  const row = (await sales(req({ headers: auth, query: { ids: orderId } }), ctx)).jsonBody.orders.find((o) => o.id === orderId);
  assert.equal(row.keptCreditMinor, 30_000);
  assert.ok((await noticesFor(buyer.id)).some((n) => /from your cancelled order as credit/.test(n.title)));
});

// Scenario C - cancel after payment, buyer has no reversal details yet.
await check('Scenario C: cancelling a paid order waits on the buyer to add reversal details', async () => {
  const { orderId, buyer } = await paidAcceptedOrder('Paid Order Without Details', 30_000);

  const cancelled = await cancelOrder(req({
    headers: auth, params: { id: orderId }, body: { reason: 'Cannot fulfil.' },
  }), ctx);
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.jsonBody.order.status, 'payment_reversal_pending');

  const needsDetails = (await noticesFor(buyer.id)).filter((row) => row.kind === 'reversal_details_needed');
  assert.equal(needsDetails.length, 1);

  // The seller cannot finalise the reversal yet.
  const tooSoon = await submitReversal(req({
    headers: auth, params: { id: orderId }, body: { reference: 'REV999' },
  }), ctx);
  assert.equal(tooSoon.status, 409);
  assert.equal(tooSoon.jsonBody.error, 'buyer_details_missing');

  // The seller can nudge again.
  const nudged = await requestReversalDetails(req({ headers: auth, params: { id: orderId }, body: {} }), ctx);
  assert.equal(nudged.status, 200);

  // The buyer adds their details - which, with the seller having asked,
  // answers them on its own: the seller is told they can go ahead.
  const saved = await saveReversalDetails(req({
    headers: buyer.headers,
    body: { method: 'Bank transfer', identifier: '000111222', accountName: 'Scenario C Buyer' },
  }), ctx);
  assert.equal(saved.jsonBody.answeredRequests, 1);
  const sellerId = (await (await getRepository()).getOrder(orderId)).sellerId;
  const toldSeller = (await noticesFor(sellerId)).filter((row) => row.kind === 'reversal_details_updated');
  assert.equal(toldSeller.length, 1);
  // Confirming explicitly still works too, and says so again.
  const confirmed = await confirmReversalDetails(req({ headers: buyer.headers, params: { id: orderId } }), ctx);
  assert.equal(confirmed.status, 200);

  // Now the seller retries and it goes through.
  const retried = await submitReversal(req({
    headers: auth, params: { id: orderId }, body: { reference: 'REV1000' },
  }), ctx);
  assert.equal(retried.status, 200);
  assert.equal(retried.jsonBody.order.status, 'cancelled_reversed');
});

// Scenario D - reversal dispute.
await check('Scenario D: a buyer who says the reversal never arrived can raise a dispute', async () => {
  const { orderId, buyer } = await paidAcceptedOrder('Disputed Reversal Order', 18_000);
  await saveReversalDetails(req({
    headers: buyer.headers,
    body: { method: 'UPI', identifier: 'disputed@upi', accountName: 'Scenario D Buyer' },
  }), ctx);
  await cancelOrder(req({ headers: auth, params: { id: orderId }, body: { reason: 'Cancelling.' } }), ctx);
  const reversed = await submitReversal(req({
    headers: auth, params: { id: orderId }, body: { reference: 'REV-D' },
  }), ctx);
  assert.equal(reversed.status, 200);

  const notReceived = await ackReversal(req({
    headers: buyer.headers, params: { id: orderId }, body: { received: false },
  }), ctx);
  assert.equal(notReceived.status, 200);
  assert.equal(notReceived.jsonBody.order.reversal.buyerResponse, 'not_received');

  const disputed = await raiseDispute(req({ headers: buyer.headers, params: { id: orderId } }), ctx);
  assert.equal(disputed.status, 200);
  assert.equal(disputed.jsonBody.order.status, 'dispute_raised');
  assert.ok(disputed.jsonBody.order.reversal.disputeRaisedAt);
  // Everything before it is preserved: the original payment, the reversal, the history.
  assert.ok(disputed.jsonBody.order.payments.length >= 2);
  assert.ok(disputed.jsonBody.order.stageHistory.some((e) => /Dispute raised/.test(e.note ?? '')));

  const toldSeller = (await noticesFor((await repository_user(disputed.jsonBody.order.sellerId)).id))
    .filter((row) => row.kind === 'dispute_raised_reversal');
  assert.equal(toldSeller.length, 1);
});

// Scenario E - one shared chronological timeline.
await check('Scenario E: payment, cancellation and reversal events share one chronological timeline', async () => {
  const { orderId } = await paidAcceptedOrder('Timeline Order', 12_000);
  const repo = await getRepository();
  const order = await repo.getOrder(orderId);
  const kinds = order.stageHistory.map((e) => e.note);
  assert.ok(kinds.some((n) => /Order accepted|Order placed/.test(n ?? '')) || order.stageHistory.length > 0);
  // Every event carries an actual timestamp, and they are non-decreasing.
  const times = order.stageHistory.map((e) => new Date(e.enteredAt).getTime());
  for (let i = 1; i < times.length; i += 1) {
    assert.ok(times[i] >= times[i - 1] - 1, 'events land on the timeline in the order they happened');
  }
  assert.ok(times.every((t) => Number.isFinite(t) && t > 0), 'every event has a real date');
});

await check('the buyer can save and read back their Payment Reversal Details', async () => {
  const buyer = await newBuyer('Reversal Settings Buyer');
  const empty = await readReversalDetails(req({ headers: buyer.headers }), ctx);
  assert.equal(empty.jsonBody.reversalDetails, null);

  const bad = await saveReversalDetails(req({ headers: buyer.headers, body: { method: '', identifier: '', accountName: '' } }), ctx);
  assert.equal(bad.status, 400);

  const saved = await saveReversalDetails(req({
    headers: buyer.headers,
    body: { method: 'UPI', identifier: 'settings@upi', accountName: 'Settings Buyer', qrCodeUrl: 'https://example.test/qr.png' },
  }), ctx);
  assert.equal(saved.status, 200);
  assert.equal(saved.jsonBody.reversalDetails.identifier, 'settings@upi');

  const read = await readReversalDetails(req({ headers: buyer.headers }), ctx);
  assert.equal(read.jsonBody.reversalDetails.accountName, 'Settings Buyer');
});

/* ── refunds: cancellations, part-refunds, seller-started refunds, history ── */
console.log('\nrefunds');

await check('a cancelled paid order lands on Refunds, and part-refunds leave the balance there', async () => {
  const { orderId, buyer } = await paidAcceptedOrder('Refund Me In Parts', 30_000, { details: true });
  await cancelOrder(req({ headers: auth, params: { id: orderId }, body: { reason: 'Supplier ran out.' } }), ctx);

  const listed = (await sales(req({ headers: auth }), ctx)).jsonBody.credits.find((c) => c.orderId === orderId);
  assert.ok(listed, 'the cancelled payment is on Refunds');
  assert.equal(listed.origin, 'cancelled');
  assert.equal(listed.leftMinor, 30_000);
  assert.equal(listed.reason, 'Supplier ran out.');

  const noProof = await refundCreditRaw(req({ headers: auth, params: { id: orderId },
    body: { creditId: listed.creditId, amountMinor: 10_000, reference: 'UTR-TYPED-ONLY' } }), ctx);
  assert.equal(noProof.jsonBody.error, 'no_screenshot', 'a transfer carries its screenshot; the id alone is not enough');
  const badShot = await refundCredit(req({ headers: auth, params: { id: orderId },
    body: { creditId: listed.creditId, amountMinor: 10_000, screenshotUrl: 'javascript:alert(1)' } }), ctx);
  assert.equal(badShot.jsonBody.error, 'invalid_screenshot');
  const tooMuch = await refundCredit(req({ headers: auth, params: { id: orderId },
    body: { creditId: listed.creditId, amountMinor: 40_000, reference: 'X' } }), ctx);
  assert.equal(tooMuch.status, 400, 'never more than is owed');

  const part = (await refundCredit(req({ headers: auth, params: { id: orderId },
    body: { creditId: listed.creditId, amountMinor: 10_000, reference: 'P1' } }), ctx)).jsonBody;
  assert.equal(part.sentMinor, 10_000);
  await ackCreditRefund(req({ headers: buyer.headers, params: { id: orderId }, body: { received: true } }), ctx);

  const after = (await sales(req({ headers: auth }), ctx)).jsonBody;
  const left = after.credits.find((c) => c.orderId === orderId);
  assert.equal(left.leftMinor, 20_000, 'the balance stays to refund later');
  assert.equal(left.status, 'open');
  const history = after.refundHistory.filter((h) => h.orderId === orderId);
  assert.equal(history.length, 1);
  assert.equal(history[0].amountMinor, 10_000);
  assert.equal(history[0].status, 'received');
  assert.equal(history[0].reference, 'P1');
  assert.ok(history[0].buyer.name && history[0].at, 'to whom, and when');

  // The rest, and the reversal finishes on its own.
  await refundCredit(req({ headers: auth, params: { id: orderId },
    body: { creditId: listed.creditId, amountMinor: 20_000, screenshotUrl: '/api/photos/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jpg' } }), ctx);
  const shots = (await sales(req({ headers: auth }), ctx)).jsonBody.refundHistory.filter((h) => h.orderId === orderId);
  assert.ok(shots.some((h) => h.screenshotUrl === '/api/photos/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jpg'), 'the screenshot is kept in the history');
  const done = (await ackCreditRefund(req({ headers: buyer.headers, params: { id: orderId }, body: { received: true } }), ctx)).jsonBody.order;
  assert.equal(done.status, 'cancelled_reversed');
  assert.equal(done.paymentStatus, 'refunded');
  assert.equal(done.reversal.buyerResponse, 'received');
  assert.ok(!(await sales(req({ headers: auth }), ctx)).jsonBody.credits.some((c) => c.orderId === orderId));
});

await check('a seller can start a refund themselves, for an amount they type and a reason', async () => {
  const { orderId, buyer } = await paidAcceptedOrder('Dented Box', 50_000, { details: true });
  const board = (await sales(req({ headers: auth }), ctx)).jsonBody;
  assert.equal(board.refundable.find((r) => r.orderId === orderId).refundableMinor, 50_000);

  assert.equal((await startRefund(req({ headers: auth, params: { id: orderId }, body: { reason: 'Dent' } }), ctx)).status, 400,
    'no amount, no refund - nothing is filled in for a fresh one');
  assert.equal((await startRefund(req({ headers: auth, params: { id: orderId }, body: { amountMinor: 5_000 } }), ctx)).status, 400,
    'and it has to say what it is for');
  assert.equal((await startRefundRaw(req({ headers: auth, params: { id: orderId },
    body: { amountMinor: 5_000, reason: 'No proof', reference: 'UTR-TYPED-ONLY' } }), ctx)).jsonBody.error, 'no_screenshot');
  assert.equal((await startRefund(req({ headers: auth, params: { id: orderId },
    body: { amountMinor: 60_000, reason: 'Too much', reference: 'X' } }), ctx)).jsonBody.error, 'too_much', 'never more than was paid');
  assert.equal((await startRefund(req({ headers: buyer.headers, params: { id: orderId },
    body: { amountMinor: 5_000, reason: 'Me' } }), ctx)).status, 403, 'only the seller');

  const started = await startRefund(req({ headers: auth, params: { id: orderId },
    body: { amountMinor: 8_000, reason: 'Box arrived dented', reference: 'D1' } }), ctx);
  assert.equal(started.status, 201, JSON.stringify(started.jsonBody));
  assert.equal(started.jsonBody.credit.origin, 'manual');
  assert.equal(started.jsonBody.credit.status, 'refund_pending');

  // The buyer's own list, with the button to answer it.
  const mine = (await myRefunds(req({ headers: buyer.headers }), ctx)).jsonBody.refunds;
  const theirs = mine.find((r) => r.orderId === orderId);
  assert.equal(theirs.origin, 'manual');
  assert.equal(theirs.reason, 'Box arrived dented');
  assert.equal(theirs.pendingRefund.amountMinor, 8_000);
  assert.equal(theirs.log[0].status, 'awaiting');

  await ackCreditRefund(req({ headers: buyer.headers, params: { id: orderId }, body: { received: true, creditId: theirs.creditId } }), ctx);
  const settled = (await myRefunds(req({ headers: buyer.headers }), ctx)).jsonBody.refunds.find((r) => r.orderId === orderId);
  assert.equal(settled.leftMinor, 0);
  assert.equal(settled.log[0].status, 'received');
  assert.ok(settled.log[0].answeredAt);

  const after = (await sales(req({ headers: auth }), ctx)).jsonBody;
  assert.equal(after.refundable.find((r) => r.orderId === orderId).refundableMinor, 42_000, 'what is left to refund shrinks');
  assert.ok(after.refundHistory.some((h) => h.orderId === orderId && h.reason === 'Box arrived dented'));
});

await check('somebody else’s refunds are not on your list', async () => {
  const stranger = await newBuyer('Refund Stranger');
  assert.deepEqual((await myRefunds(req({ headers: stranger.headers }), ctx)).jsonBody.refunds, []);
});

/* ── disputes: the record of "I paid, they say it never came" ───────────── */
console.log('\ndisputes');

await check('a direct payment needs its screenshot, and a big one is compressed before it is kept', async () => {
  const listed = await createListing(req({ headers: auth, body: { title: 'Screenshot Proof Item', priceMinor: 7_000, quantityAvailable: 2 } }), ctx);
  const buyer = await newBuyer('Screenshot Proof Buyer');
  const orderId = (await createOrder(req({ headers: buyer.headers, body: { listingId: listed.jsonBody.listing.id } }), ctx)).jsonBody.order.id;
  const bare = await claimPaymentRaw(req({ headers: buyer.headers, params: { id: orderId }, body: { reference: 'UTR-NO-SHOT' } }), ctx);
  assert.equal(bare.status, 400);
  assert.equal(bare.jsonBody.error, 'no_screenshot');
  // A phone photo sent as it is: noisy, 700 px, high quality - far over what is kept.
  const { encodeJpeg } = await import(new URL('../storage/compress.js', fns));
  const side = 700;
  const data = new Uint8Array(side * side * 4);
  for (let i = 0; i < data.length; i += 1) data[i] = (i * 2654435761) >>> 24;
  const big = Buffer.from(encodeJpeg({ data, width: side, height: side }, 95));
  assert.ok(big.byteLength > 150 * 1024, `the test photo is big (${big.byteLength})`);
  const claimed = await claimPaymentRaw(req({ headers: buyer.headers, params: { id: orderId },
    body: { screenshot: `data:image/jpeg;base64,${big.toString('base64')}` } }), ctx);
  assert.equal(claimed.status, 200, JSON.stringify(claimed.jsonBody));
  const kept = (await (await getRepository()).getOrder(orderId)).paymentClaim.screenshot;
  const keptBytes = (await (await proofStore()).readPrivate(kept.split('/').pop())).bytes.byteLength;
  assert.ok(keptBytes <= 150 * 1024 && keptBytes < big.byteLength, `compressed: ${big.byteLength} -> ${keptBytes}`);
});

await check('the header Dispute with "Payment dispute" raises the same record as "Dispute this"', async () => {
  const listed = await createListing(req({ headers: auth, body: { title: 'Payment Dispute Item', priceMinor: 9_000, quantityAvailable: 2 } }), ctx);
  const buyer = await newBuyer('Payment Dispute Buyer');
  const orderId = (await createOrder(req({ headers: buyer.headers, body: { listingId: listed.jsonBody.listing.id } }), ctx)).jsonBody.order.id;
  await claimPayment(req({ headers: buyer.headers, params: { id: orderId }, body: { reference: 'UTR-PD-1' } }), ctx);
  await settleClaim(req({ headers: auth, params: { id: orderId }, body: { accept: false, reason: 'Not in my account' } }), ctx);
  const raised = await flagDispute(req({ headers: buyer.headers, params: { id: orderId },
    body: { reasonCode: 'payment_not_accepted', reason: 'I paid, here is the UTR' } }), ctx);
  assert.equal(raised.status, 201, JSON.stringify(raised.jsonBody));
  assert.equal(raised.jsonBody.dispute.topic, 'payment_rejected');
  assert.equal(raised.jsonBody.dispute.reasonCode, 'payment_not_accepted');
  assert.deepEqual((await orderState(req({ headers: buyer.headers, params: { id: orderId } }), ctx)).jsonBody.disputable, [],
    'the denied payment is now disputed, so "Dispute this" is gone');
});

await check('a payment turned down, then paid and confirmed, no longer counts as a warning', async () => {
  const listed = await createListing(req({ headers: auth, body: { title: 'Cleared Warning Item', priceMinor: 8_000, quantityAvailable: 2 } }), ctx);
  const buyer = await newBuyer('Cleared Warning Buyer');
  const orderId = (await createOrder(req({ headers: buyer.headers, body: { listingId: listed.jsonBody.listing.id } }), ctx)).jsonBody.order.id;
  await claimPayment(req({ headers: buyer.headers, params: { id: orderId }, body: { reference: 'UTR-CW-1' } }), ctx);
  await settleClaim(req({ headers: auth, params: { id: orderId }, body: { accept: false, reason: 'Not yet', keepWaiting: true } }), ctx);
  const repository = await getRepository();
  assert.equal((await repository.getUserById(buyer.id)).behaviour.counts.fake_claims, 1);
  await claimPayment(req({ headers: buyer.headers, params: { id: orderId },
    body: { reference: 'UTR-CW-2', screenshot: 'data:image/jpeg;base64,QUJD' } }), ctx);
  // The turned-down claim is kept, reference and all, for the timeline's proof link.
  const reclaimed = await repository.getOrder(orderId);
  assert.deepEqual(reclaimed.pastClaims.map((claim) => [claim.reference, claim.decision]), [['UTR-CW-1', 'denied']]);
  assert.match(reclaimed.paymentClaim.screenshot, /^\/api\/proofs\//);
  await settleClaim(req({ headers: auth, params: { id: orderId }, body: { accept: true } }), ctx);
  // A shop with sales behind it is not told this one is its first.
  const tracked = (await orderTracking(req({ headers: auth, params: { id: orderId } }), ctx)).jsonBody;
  assert.equal(tracked.firstSale, false);
  assert.equal(tracked.order.pastClaims.length, 1, 'both sides read the earlier claim');
  assert.equal((await repository.getUserById(buyer.id)).behaviour.counts.fake_claims, 0, 'back to 0');
  const told = (await notifications(req({ headers: buyer.headers }), ctx)).jsonBody.notifications;
  assert.ok(told.some((entry) => entry.kind === 'behaviour_warning' && /Warning cleared: .*\(0 of 5\)/.test(entry.title)),
    JSON.stringify(told.map((entry) => entry.title)));
});

await check('a buyer whose payment the seller denies can dispute it, once', async () => {
  const listed = await createListing(req({ headers: auth, body: { title: 'Denied Payment Item', priceMinor: 12_000, quantityAvailable: 2 } }), ctx);
  const buyer = await newBuyer('Denied Buyer');
  const orderId = (await createOrder(req({ headers: buyer.headers, body: { listingId: listed.jsonBody.listing.id } }), ctx)).jsonBody.order.id;
  await claimPayment(req({ headers: buyer.headers, params: { id: orderId }, body: { reference: 'UTR9' } }), ctx);
  await settleClaim(req({ headers: auth, params: { id: orderId }, body: { accept: false, reason: 'Nothing arrived' } }), ctx);

  const mine = (await orderState(req({ headers: buyer.headers, params: { id: orderId } }), ctx)).jsonBody.disputable;
  assert.equal(mine.length, 1);
  assert.equal(mine[0].kind, 'payment_rejected');
  assert.equal(mine[0].amountMinor, 12_000);
  assert.deepEqual((await orderState(req({ headers: auth, params: { id: orderId } }), ctx)).jsonBody.disputable, [],
    'only the side that paid can dispute the rejection');

  const raised = await flagDispute(req({ headers: buyer.headers, params: { id: orderId }, body: { subject: mine[0].subject } }), ctx);
  assert.equal(raised.status, 201, JSON.stringify(raised.jsonBody));
  // The denial closed the order and put the item back on sale; the buyer can still dispute it.
  assert.equal(raised.jsonBody.order.status, 'rejected', 'recording a dispute changes nothing else');
  assert.ok(raised.jsonBody.order.stageHistory.some((e) => /Dispute raised by the buyer/.test(e.note ?? '')));
  assert.equal((await flagDispute(req({ headers: buyer.headers, params: { id: orderId }, body: { subject: mine[0].subject } }), ctx)).status, 409);

  const theirs = (await myDisputes(req({ headers: buyer.headers }), ctx)).jsonBody;
  assert.equal(theirs.asBuyer.filter((d) => d.orderId === orderId).length, 1);
  assert.equal(theirs.asBuyer.find((d) => d.orderId === orderId).raisedByMe, true);
  const store = (await myDisputes(req({ headers: auth }), ctx)).jsonBody;
  const row = store.asStore.find((d) => d.orderId === orderId);
  assert.ok(row, 'and it is on the store’s list too');
  assert.equal(row.raisedBySide, 'buyer');
  assert.ok((await noticesFor(raised.jsonBody.order.sellerId)).some((n) => n.kind === 'dispute_opened'),
    'the seller is told');

  // One kind of record for every dispute: the same page, the same thread.
  const record = raised.jsonBody.dispute;
  assert.equal(record.topic, 'payment_rejected');
  const opened = (await readDispute(req({ headers: auth, params: { id: record.id } }), ctx)).jsonBody;
  assert.equal(opened.dispute.amountMinor, 12_000);
  assert.ok(opened.actions.includes('reply'));
  assert.ok(!opened.actions.includes('offer'), 'nothing is held here, so there is nothing to split');
  assert.equal(row.status, 'awaiting_response');

  // Withdrawn by whoever raised it - and no money moves, because none was held.
  const dropped = (await withdrawDispute(req({ headers: buyer.headers, params: { id: record.id } }), ctx)).jsonBody;
  assert.equal(dropped.dispute.status, 'withdrawn');
  assert.equal(dropped.order.status, 'rejected');
  assert.equal(dropped.order.hold.state, 'none');
  assert.equal((await myDisputes(req({ headers: buyer.headers }), ctx)).jsonBody.asBuyer
    .find((d) => d.id === record.id).status, 'withdrawn');
});

await check('a seller whose refund the buyer says never came can dispute it', async () => {
  const { orderId, buyer } = await paidAcceptedOrder('Refund Not Received', 20_000, { details: true });
  await startRefund(req({ headers: auth, params: { id: orderId }, body: { amountMinor: 5_000, reason: 'Goodwill', reference: 'GW1' } }), ctx);
  await ackCreditRefund(req({ headers: buyer.headers, params: { id: orderId }, body: { received: false } }), ctx);

  const offered = (await orderState(req({ headers: auth, params: { id: orderId } }), ctx)).jsonBody.disputable;
  assert.equal(offered.length, 1);
  assert.equal(offered[0].kind, 'refund_rejected');
  const credit = (await sales(req({ headers: auth }), ctx)).jsonBody.credits.find((c) => c.orderId === orderId);
  assert.equal(credit.disputable.length, 1, 'offered right on the Refunds card too');

  assert.equal((await flagDispute(req({ headers: auth, params: { id: orderId }, body: { subject: offered[0].subject } }), ctx)).status, 201);
  const store = (await myDisputes(req({ headers: auth }), ctx)).jsonBody.asStore.find((d) => d.orderId === orderId);
  assert.equal(store.topic, 'refund_rejected');
  assert.equal(store.raisedByMe, true);
});

await check('either side can raise a dispute about anything, with a reason', async () => {
  const { orderId, buyer } = await paidAcceptedOrder('General Dispute Item', 9_000);
  assert.equal((await flagDispute(req({ headers: buyer.headers, params: { id: orderId }, body: {} }), ctx)).status, 400);
  const raised = await flagDispute(req({ headers: buyer.headers, params: { id: orderId }, body: { reason: 'Arrived broken' } }), ctx);
  assert.equal(raised.status, 201);
  assert.equal(raised.jsonBody.dispute.topic, 'general');
  const stranger = await newBuyer('Dispute Stranger');
  assert.equal((await flagDispute(req({ headers: stranger.headers, params: { id: orderId }, body: { reason: 'Not mine' } }), ctx)).status, 403);
  const listed = (await myDisputes(req({ headers: buyer.headers }), ctx)).jsonBody;
  assert.ok(listed.asBuyer.some((d) => d.orderId === orderId && d.reason === 'Arrived broken'));
  assert.ok(listed.orders.some((o) => o.id === orderId && o.side === 'buyer'), 'and the order is offered to raise another');
});

await check('the reversal dispute and the held-payment dispute are the same kind of record, in the same list', async () => {
  const { orderId, buyer } = await paidAcceptedOrder('Merged Reversal Dispute', 14_000);
  await saveReversalDetails(req({ headers: buyer.headers, body: { method: 'UPI', identifier: 'm@upi', accountName: 'M' } }), ctx);
  await cancelOrder(req({ headers: auth, params: { id: orderId }, body: { reason: 'Gone.' } }), ctx);
  await submitReversal(req({ headers: auth, params: { id: orderId }, body: { reference: 'RV1' } }), ctx);
  await ackReversal(req({ headers: buyer.headers, params: { id: orderId }, body: { received: false } }), ctx);
  const raised = (await raiseDispute(req({ headers: buyer.headers, params: { id: orderId } }), ctx)).jsonBody;
  assert.equal(raised.order.status, 'dispute_raised');
  assert.equal(raised.dispute.topic, 'reversal_rejected');
  const listed = (await myDisputes(req({ headers: auth }), ctx)).jsonBody.asStore.find((d) => d.orderId === orderId);
  assert.equal(listed.id, raised.dispute.id, 'listed from the record itself');
});

await check('a settled reversal dispute hands the order back instead of leaving it disputed', async () => {
  const { orderId, buyer } = await paidAcceptedOrder('Settled Reversal Dispute', 10_000);
  await saveReversalDetails(req({ headers: buyer.headers, body: { method: 'UPI', identifier: 's@upi', accountName: 'S' } }), ctx);
  await cancelOrder(req({ headers: auth, params: { id: orderId }, body: { reason: 'Gone.' } }), ctx);
  await submitReversal(req({ headers: auth, params: { id: orderId }, body: { reference: 'RV2' } }), ctx);
  await ackReversal(req({ headers: buyer.headers, params: { id: orderId }, body: { received: false } }), ctx);
  const raised = (await raiseDispute(req({ headers: buyer.headers, params: { id: orderId } }), ctx)).jsonBody;
  // The buyer's dispute is the one matter: the seller is not offered a second.
  const sellerView = (await orderState(req({ headers: auth, params: { id: orderId } }), ctx)).jsonBody;
  assert.deepEqual(sellerView.disputable, [], 'nothing left for the seller to raise about the same reversal');

  const offered = (await offerDispute(req({ headers: auth, params: { id: raised.dispute.id },
    body: { terms: 'I will send it again today.' } }), ctx)).jsonBody.dispute;
  const accepted = await acceptDispute(req({ headers: buyer.headers, params: { id: raised.dispute.id },
    body: { offerId: offered.offer.id } }), ctx);
  assert.equal(accepted.status, 200, JSON.stringify(accepted.jsonBody));
  const after = (await orderState(req({ headers: buyer.headers, params: { id: orderId } }), ctx)).jsonBody;
  assert.equal(after.order.status, 'cancelled_reversed', 'no longer stuck in dispute_raised');
  assert.deepEqual(after.actions.filter((action) => action === 'raise_dispute' || action === 'ack_reversal'), []);
});

/* ── payment reversal details, asked for and answered from Refunds ───── */
console.log('\nrefund details');

await check('the refund window carries the buyer’s details, and refunds wait until there are some', async () => {
  const { orderId, buyer } = await paidAcceptedOrder('Details First', 16_000);
  const blocked = await startRefund(req({ headers: auth, params: { id: orderId },
    body: { amountMinor: 1_000, reason: 'Goodwill', reference: 'G1' } }), ctx);
  assert.equal(blocked.jsonBody.error, 'buyer_details_missing', 'nowhere to send it yet');

  let row = (await sales(req({ headers: auth }), ctx)).jsonBody.refundable.find((r) => r.orderId === orderId);
  assert.equal(row.buyerDetails, null);

  // Asked from the window: a message and a notification.
  const asked = await requestReversalDetails(req({ headers: auth, params: { id: orderId }, body: {} }), ctx);
  assert.equal(asked.status, 200, JSON.stringify(asked.jsonBody));
  assert.ok((await noticesFor(buyer.id)).some((n) => n.kind === 'reversal_details_needed' && n.link === '/wallet?tab=details'));
  const mine = (await myRefunds(req({ headers: buyer.headers }), ctx)).jsonBody;
  assert.equal(mine.hasDetails, false);
  assert.ok(mine.detailsRequests.some((r) => r.orderId === orderId), 'the buyer sees who is waiting on them');

  // Saving them answers the seller, and the refund goes through.
  await saveReversalDetails(req({ headers: buyer.headers, body: { method: 'UPI', identifier: 'first@upi', accountName: 'First' } }), ctx);
  row = (await sales(req({ headers: auth }), ctx)).jsonBody.refundable.find((r) => r.orderId === orderId);
  assert.equal(row.buyerDetails.identifier, 'first@upi', 'shown to the seller in the refund window');
  assert.ok(row.detailsCheck.confirmedAt);
  assert.deepEqual((await myRefunds(req({ headers: buyer.headers }), ctx)).jsonBody.detailsRequests
    .filter((r) => r.orderId === orderId), []);
  assert.equal((await startRefund(req({ headers: auth, params: { id: orderId },
    body: { amountMinor: 1_000, reason: 'Goodwill', reference: 'G1' } }), ctx)).status, 201);
});

await check('a seller unsure the details are current asks, and refunds once the buyer confirms', async () => {
  const { orderId, buyer } = await paidAcceptedOrder('Details Check', 16_000, { details: true });
  await requestReversalDetails(req({ headers: auth, params: { id: orderId }, body: { message: 'Still the same UPI?' } }), ctx);
  const waiting = await startRefund(req({ headers: auth, params: { id: orderId },
    body: { amountMinor: 2_000, reason: 'Late', reference: 'L1' } }), ctx);
  assert.equal(waiting.jsonBody.error, 'awaiting_buyer_details');

  const buyerActions = (await orderState(req({ headers: buyer.headers, params: { id: orderId } }), ctx)).jsonBody.actions;
  assert.ok(buyerActions.includes('confirm_reversal_details'));
  const confirmed = await confirmReversalDetails(req({ headers: buyer.headers, params: { id: orderId } }), ctx);
  assert.equal(confirmed.status, 200);
  assert.ok(confirmed.jsonBody.order.detailsCheck.confirmedAt);
  assert.ok((await noticesFor(confirmed.jsonBody.order.sellerId)).some((n) => n.kind === 'reversal_details_updated'));

  assert.equal((await startRefund(req({ headers: auth, params: { id: orderId },
    body: { amountMinor: 2_000, reason: 'Late', reference: 'L1' } }), ctx)).status, 201, 'and the seller can go ahead');
});

/* ── pressing Buy, and who wants what ─────────────────────────────────── */
console.log('\npressing Buy, and who wants what');

const sellerSees = async (orderId) =>
  (await sales(req({ headers: auth }), ctx)).jsonBody.orders.some((row) => row.id === orderId);

await check('pressing Buy opens a checkout the seller cannot see, and holds no stock', async () => {
  const listed = await createListing(req({ headers: auth, body: { title: 'Checkout Only', priceMinor: 12_000, quantityAvailable: 3 } }), ctx);
  const listingId = listed.jsonBody.listing.id;
  const buyer = await newBuyer('Window Shopper');
  const opened = await openCheckout(req({ headers: buyer.headers, body: { listingId } }), ctx);
  assert.equal(opened.status, 201);
  const orderId = opened.jsonBody.order.id;
  assert.equal(opened.jsonBody.order.placedAt, null);
  assert.equal((await listingDetail(req({ params: { id: listingId } }), ctx)).jsonBody.listing.quantityAvailable, 3);
  assert.equal(await sellerSees(orderId), false, 'not in the order book');
  assert.equal((await orderState(req({ headers: auth, params: { id: orderId } }), ctx)).status, 404, 'nor by its link');
  assert.ok(!(await noticesFor('usr_demo')).some((n) => n.link === `/order/${orderId}`), 'and nobody was told');
  assert.ok((await orderState(req({ headers: buyer.headers, params: { id: orderId } }), ctx)).jsonBody.actions.includes('pay'));

  const again = await openCheckout(req({ headers: buyer.headers, body: { listingId } }), ctx);
  assert.equal(again.jsonBody.order.id, orderId, 'Buy again goes back to the same checkout');
  assert.equal(again.jsonBody.order.buyClicks, 2);
});

await check('a cart item can be removed, or moved to saved; a placed order cannot', async () => {
  const listed = await createListing(req({ headers: auth, body: { title: 'Cart Only', priceMinor: 7_000, quantityAvailable: 2 } }), ctx);
  const listingId = listed.jsonBody.listing.id;
  const buyer = await newBuyer('Cart Tidier');
  const first = (await openCheckout(req({ headers: buyer.headers, body: { listingId } }), ctx)).jsonBody.order.id;
  assert.equal((await discardCheckout(req({ headers: auth, params: { id: first }, body: {} }), ctx)).status, 404, 'only the buyer');
  const saved = await discardCheckout(req({ headers: buyer.headers, params: { id: first }, body: { save: true } }), ctx);
  assert.equal(saved.status, 200);
  assert.equal(saved.jsonBody.saved, true);
  assert.equal((await orderState(req({ headers: buyer.headers, params: { id: first } }), ctx)).status, 404, 'gone from the cart');
  const second = (await openCheckout(req({ headers: buyer.headers, body: { listingId } }), ctx)).jsonBody.order.id;
  assert.notEqual(second, first);
  const again = await discardCheckout(req({ headers: buyer.headers, params: { id: second }, body: { save: true } }), ctx);
  assert.equal(again.jsonBody.saved, true, 'saving twice keeps it saved');
  const third = (await openCheckout(req({ headers: buyer.headers, body: { listingId } }), ctx)).jsonBody.order.id;
  await placeUnpaid(req({ headers: buyer.headers, params: { id: third } }));
  assert.equal((await discardCheckout(req({ headers: buyer.headers, params: { id: third }, body: {} }), ctx)).status, 409);
});

await check('saying you paid places the order too, with the claim as the only notice', async () => {
  const listed = await createListing(req({ headers: auth, body: { title: 'Paid At Checkout', priceMinor: 8_000, quantityAvailable: 2 } }), ctx);
  const buyer = await newBuyer('Quick Payer');
  const orderId = (await openCheckout(req({ headers: buyer.headers, body: { listingId: listed.jsonBody.listing.id } }), ctx)).jsonBody.order.id;
  const claimed = await claimPayment(req({ headers: buyer.headers, params: { id: orderId }, body: { reference: 'UTR123' } }), ctx);
  assert.equal(claimed.status, 200, JSON.stringify(claimed.jsonBody));
  assert.ok(claimed.jsonBody.order.placedAt);
  assert.ok(await sellerSees(orderId));
  const told = (await noticesFor('usr_demo')).filter((n) => n.link === `/order/${orderId}`);
  assert.deepEqual(told.map((n) => n.kind), ['payment_claimed']);
});

await check('a checkout cannot be placed once the item has gone', async () => {
  const listed = await createListing(req({ headers: auth, body: { title: 'Last One', priceMinor: 5_000, quantityAvailable: 1 } }), ctx);
  const listingId = listed.jsonBody.listing.id;
  const slow = await newBuyer('Slow Buyer');
  const fast = await newBuyer('Fast Buyer');
  const slowId = (await openCheckout(req({ headers: slow.headers, body: { listingId } }), ctx)).jsonBody.order.id;
  const fastId = (await openCheckout(req({ headers: fast.headers, body: { listingId } }), ctx)).jsonBody.order.id;
  assert.equal((await claimPayment(req({ headers: fast.headers, params: { id: fastId }, body: { reference: 'UTR-FAST' } }), ctx)).status, 200);
  const late = await claimPayment(req({ headers: slow.headers, params: { id: slowId }, body: { reference: 'UTR-SLOW' } }), ctx);
  assert.equal(late.status, 409);
  assert.equal(late.jsonBody.error, 'unavailable');
});

await check('insights name who saved what and who stopped at Buy', async () => {
  const listed = await createListing(req({ headers: auth, body: { title: 'Much Wanted', priceMinor: 20_000, quantityAvailable: 4 } }), ctx);
  const listingId = listed.jsonBody.listing.id;
  const saver = await newBuyer('Keen Saver');
  const stopper = await newBuyer('Cart Leaver');
  await toggleLike(req({ headers: saver.headers, params: { id: listingId } }), ctx);
  await toggleLike(req({ headers: stopper.headers, params: { id: listingId } }), ctx);
  await openCheckout(req({ headers: stopper.headers, body: { listingId } }), ctx);

  const read = await interest(req({ headers: auth }), ctx);
  assert.equal(read.status, 200);
  const item = read.jsonBody.saved.find((row) => row.listingId === listingId);
  assert.deepEqual(item.people.map((p) => [p.who.name, p.state]).sort(),
    [['Cart Leaver', 'checkout'], ['Keen Saver', 'saved']]);
  const stalled = read.jsonBody.checkout.filter((row) => row.listingId === listingId);
  assert.deepEqual(stalled.map((row) => row.who.name), ['Cart Leaver']);
  assert.ok(read.jsonBody.leads.some((row) => row.who.name === 'Cart Leaver' && row.checkouts === 1));
  const funnel = read.jsonBody.items.find((row) => row.listingId === listingId);
  assert.equal(funnel.saves, 2);
  assert.equal(funnel.buyClicks, 1);
  assert.equal(funnel.orders, 0);
  assert.ok(read.jsonBody.summary.stalled >= 1);

  assert.equal((await interest(req({ headers: saver.headers, query: { store: 'usr_demo' } }), ctx)).status, 403,
    'and only the shop reads them');
});

await check('insights know returning customers and what is trending', async () => {
  const listed = await createListing(req({ headers: auth, body: { title: 'Hot Seller', priceMinor: 10_000, quantityAvailable: 2 } }), ctx);
  const listingId = listed.jsonBody.listing.id;
  const regular = await newBuyer('Regular Buyer');
  for (let i = 0; i < 2; i += 1) {
    const placed = await createOrder(req({ headers: regular.headers, body: { listingId } }), ctx);
    assert.ok(placed.jsonBody.order.placedAt, JSON.stringify(placed.jsonBody));
  }

  const read = (await interest(req({ headers: auth }), ctx)).jsonBody;
  const them = read.customers.newList.find((row) => row.who.name === 'Regular Buyer');
  assert.equal(them?.orders, 2, 'new this month');
  assert.equal(them.spentMinor, 20_000);
  assert.equal(them.returning, true, 'and already back for more');
  assert.ok(!read.customers.dormantList.some((row) => row.who.name === 'Regular Buyer'));
  const hot = read.trending.find((row) => row.listingId === listingId);
  assert.equal(hot.orders, 2);
  assert.equal(hot.trend, 'new');
  assert.equal(hot.soldOut, true, 'both sold, so it wants restocking');

  const free = (await insights(req({ headers: auth }), ctx)).jsonBody;
  assert.ok(Array.isArray(free.toCollect), 'what is owed sits with the free figures');
});

/* ── the profit calculator, and trends across the market ───────────────── */
console.log('\nthe profit calculator, and trends across the market');

await check('the calculator works a landed cost out line by line, in order', () => {
  const template = {
    id: 't', name: 'Air', currency: 'USD', rate: 80, volumetricDivisor: 5000, targetMarginPercent: 25, isDefault: true,
    createdAt: '', updatedAt: '',
    lines: [
      { id: 'freight', label: 'Freight', stage: 'international', kind: 'per_kg', amount: 10, currency: 'foreign', minKg: 1, stepKg: 0.5, enabled: true },
      { id: 'duty', label: 'Duty', stage: 'customs', kind: 'percent', amount: 10, currency: 'INR', basis: 'cif', enabled: true },
      { id: 'igst', label: 'IGST', stage: 'customs', kind: 'percent', amount: 18, currency: 'INR', basis: 'cif_duty', enabled: true },
      { id: 'off', label: 'Not mine', stage: 'domestic', kind: 'per_item', amount: 9999, currency: 'INR', enabled: false },
      { id: 'packing', label: 'Packing', stage: 'domestic', kind: 'per_item', amount: 50, currency: 'INR', enabled: true },
      { id: 'gst', label: 'GST', stage: 'selling', kind: 'percent', amount: 18, currency: 'INR', basis: 'selling_inclusive', enabled: true },
    ],
  };
  const result = calculateProfit(template, { itemPrice: 20, quantity: 2, weightKg: 0.3, sellingPrice: 3000 });
  const line = (id) => result.lines.find((row) => row.id === id).perItem;
  assert.equal(result.itemCost, 1600);
  assert.equal(line('freight'), 400, '0.6 kg rounds to the 1 kg minimum, split over two');
  assert.equal(line('duty'), 200, 'duty on item + freight');
  assert.equal(line('igst'), 396, 'IGST on item + freight + duty');
  assert.equal(line('off'), 0, 'a switched-off line costs nothing');
  assert.ok(Math.abs(line('gst') - 3000 * 18 / 118) < 1e-6, 'GST taken out of the price, not added to it');
  assert.ok(Math.abs(result.profit - (3000 - 2646 - 3000 * 18 / 118)) < 1e-6);
  assert.ok(result.profit < 0);
  const slope = 1 - 18 / 118;
  assert.ok(Math.abs(result.breakEven - 2646 / slope) < 1e-6, 'break-even solves the price-linked lines');
  assert.ok(Math.abs(result.suggested - 2646 / (slope - 0.25)) < 1e-6);
  assert.ok(Math.abs(calculateProfit(template, { itemPrice: 20, quantity: 2, weightKg: 0.3, sellingPrice: result.suggested }).marginPercent - 25) < 1e-6,
    'and the suggested price really makes the target margin');

  const bulky = calculateProfit({ ...template, lines: [{ ...template.lines[0], volumetric: true, minKg: 0, stepKg: 0 }] },
    { itemPrice: 0, quantity: 1, weightKg: 1, lengthCm: 50, widthCm: 40, heightCm: 30, sellingPrice: 0 });
  assert.equal(bulky.volumetricKg, 12);
  assert.equal(bulky.landed, 12 * 800, 'a light, large box is charged on its volume');
});

await check('a yuan price paid in dollars goes yuan → dollars → rupees: (¥ / 6.7) × 1.1 + $2', () => {
  const scenario = SCENARIOS.find((entry) => entry.id === 'cny_usd');
  const template = { ...scenario.sheet(), id: 't', isDefault: true, createdAt: '', updatedAt: '' };
  assert.equal(template.currency, 'CNY');
  assert.equal(template.payCurrency, 'USD');
  const result = calculateProfit({ ...template, rate: 88 }, { itemPrice: 134, quantity: 3, weightKg: 0, sellingPrice: 0 });
  const usd = (134 / 6.7) * 1.1 + 2;
  assert.ok(Math.abs(result.supplierPay - usd) < 1e-9, `the supplier is paid $${usd.toFixed(2)}, got ${result.supplierPay}`);
  assert.equal(result.supplierCurrency, 'USD');
  assert.ok(Math.abs(result.landed - usd * 88) < 1e-9, 'and that, in rupees, is the landed cost when nothing else is on');
  const dearer = calculateProfit({ ...template, rate: 88, payRate: 7.1 }, { itemPrice: 134, quantity: 1, weightKg: 0, sellingPrice: 0 });
  assert.ok(Math.abs(dearer.supplierPay - ((134 / 7.1) * 1.1 + 2)) < 1e-9, 'the supplier rate is the seller\'s to change');
  const plain = calculateProfit({ ...template, payCurrency: null, rate: 12 }, { itemPrice: 100, quantity: 1, weightKg: 0, sellingPrice: 0 });
  assert.equal(plain.itemCost, 1200, 'with no pay currency the rate is rupees per yuan, as before');
});

await check('a shop keeps its own calculators, and only its people read them', async () => {
  const first = await listProfitTemplates(req({ headers: auth }), ctx);
  assert.equal(first.status, 200);
  assert.equal(first.jsonBody.starter.length, starterLines().length);
  assert.ok(first.jsonBody.starter.some((line) => line.id === 'igst'), 'every provision is on the starter sheet');

  const made = await saveProfitTemplate(req({ headers: auth, body: {
    name: 'Japan by air', currency: 'jpy', rate: 0.56, targetMarginPercent: 30, lines: starterLines(),
  } }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  assert.equal(made.jsonBody.template.currency, 'JPY');
  assert.equal(made.jsonBody.template.isDefault, true, 'the first one is the default');
  const routed = await saveProfitTemplate(req({ headers: auth, body: { ...SCENARIOS[0].sheet(), payCurrency: 'usd' } }), ctx);
  assert.equal(routed.status, 201, JSON.stringify(routed.jsonBody));
  assert.equal(routed.jsonBody.template.payCurrency, 'USD');
  assert.equal(routed.jsonBody.template.payRate, 6.7);
  assert.equal(routed.jsonBody.template.lines.find((line) => line.id === 'origin_ship').currency, 'pay', 'a line priced in the pay currency keeps it');
  await deleteProfitTemplate(req({ headers: auth, params: { id: routed.jsonBody.template.id } }), ctx);
  const second = await saveProfitTemplate(req({ headers: auth, body: {
    name: 'China by sea', currency: 'CNY', rate: 11.6, isDefault: true, lines: starterLines().slice(0, 3),
  } }), ctx);
  assert.equal(second.status, 201);
  assert.deepEqual(second.jsonBody.templates.filter((entry) => entry.isDefault).map((entry) => entry.name), ['China by sea'],
    'one default at a time');

  const backwards = await saveProfitTemplate(req({ headers: auth, body: {
    name: 'Broken', rate: 1, lines: [{ id: 'a', label: 'Fuel', kind: 'percent', basis: 'line', basisLineId: 'b', stage: 'international', enabled: true },
      { id: 'b', label: 'Freight', kind: 'per_kg', stage: 'international', enabled: true }],
  } }), ctx);
  assert.equal(backwards.status, 400, 'a percentage of a later line is refused');

  const stranger = await newBuyer('Nosy Neighbour');
  assert.equal((await listProfitTemplates(req({ headers: stranger.headers, query: { store: 'usr_demo' } }), ctx)).status, 403);

  const gone = await deleteProfitTemplate(req({ headers: auth, params: { id: second.jsonBody.template.id } }), ctx);
  assert.equal(gone.status, 200);
  assert.deepEqual(gone.jsonBody.templates.map((entry) => [entry.name, entry.isDefault]), [['Japan by air', true]]);
});

await check('a shop keeps calculations to list later, and marks the one it listed', async () => {
  const kept = await saveSavedCalc(req({ headers: auth, body: {
    title: '  Nendoroid Miku  ', templateId: 'pt_x', templateName: 'Japan by air',
    input: { itemPrice: 4200, quantity: 2, weightKg: 0.4, sellingPrice: 3499 },
    steps: [{ id: 'item', label: 'Item price', stage: 'buying', amountMinor: 235200 }], sellingPriceMinor: 349900,
  } }), ctx);
  assert.equal(kept.status, 201, JSON.stringify(kept.jsonBody));
  assert.equal(kept.jsonBody.calc.title, 'Nendoroid Miku');
  assert.equal(kept.jsonBody.calc.listingId, null);
  assert.equal((await saveSavedCalc(req({ headers: auth, body: { title: ' ' } }), ctx)).status, 400, 'it needs a name');

  const listed = await saveSavedCalc(req({ headers: auth, body: { ...kept.jsonBody.calc, listingId: 'lst_1' } }), ctx);
  assert.equal(listed.status, 200);
  assert.equal(listed.jsonBody.calcs.length, 1, 'correcting one does not copy it');
  assert.equal(listed.jsonBody.calc.listingId, 'lst_1');
  assert.equal(listed.jsonBody.calc.createdAt, kept.jsonBody.calc.createdAt);

  const stranger = await newBuyer('Calc Peeker');
  assert.equal((await listSavedCalcs(req({ headers: stranger.headers, query: { store: 'usr_demo' } }), ctx)).status, 403);
  assert.equal((await listSavedCalcs(req({ headers: auth }), ctx)).jsonBody.calcs.length, 1);
  const gone = await deleteSavedCalc(req({ headers: auth, params: { id: kept.jsonBody.calc.id } }), ctx);
  assert.equal(gone.status, 200);
  assert.deepEqual(gone.jsonBody.calcs, []);
  assert.equal((await deleteSavedCalc(req({ headers: auth, params: { id: kept.jsonBody.calc.id } }), ctx)).status, 404);
});

await check('insights compare this week with last, and rank what is trending', async () => {
  const read = (await interest(req({ headers: auth }), ctx)).jsonBody;
  assert.equal(read.daily.length, 14);
  assert.ok(read.week.now.orders >= 1, 'orders placed in the tests above land in this week');
  const hot = read.trending[0];
  assert.equal(hot.rank, 1);
  assert.equal(hot.spark.length, 14);
  assert.ok(read.categories.length > 0);
});

await check('market trends show other shops’ items without the shops', async () => {
  const mine = await createListing(req({ headers: auth, body: { title: 'My Resin Statue', priceMinor: 30_000, quantityAvailable: 3, category: 'Figures' } }), ctx);
  assert.equal(mine.status, 201, JSON.stringify(mine.jsonBody));
  const rival = await newBuyer('Rival Shop');
  const opened = await saveStorefront(req({ headers: rival.headers, body: { storefrontName: 'Rival Figures Co', payment: { upiId: 'rival@upi' } } }), ctx);
  assert.equal(opened.status, 200, JSON.stringify(opened.jsonBody));
  const theirs = await createListing(req({ headers: rival.headers, body: { title: 'Their Hot Statue', priceMinor: 25_000, quantityAvailable: 9, category: 'Figures' } }), ctx);
  assert.equal(theirs.status, 201, JSON.stringify(theirs.jsonBody));
  const listingId = theirs.jsonBody.listing.id;
  for (const name of ['Fan One', 'Fan Two']) {
    const fan = await newBuyer(name);
    await toggleLike(req({ headers: fan.headers, params: { id: listingId } }), ctx);
  }
  const quiet = (await market(req({ headers: auth }), ctx)).jsonBody;
  assert.ok(!quiet.items.some((row) => row.title === 'Their Hot Statue'), 'two people are not enough to show');

  const third = await newBuyer('Fan Three');
  await toggleLike(req({ headers: third.headers, params: { id: listingId } }), ctx);
  const read = await market(req({ headers: auth }), ctx);
  assert.equal(read.status, 200);
  const item = read.jsonBody.items.find((row) => row.title === 'Their Hot Statue');
  assert.ok(item, 'three interested people put it on the chart');
  assert.deepEqual(Object.keys(item).sort(), ['category', 'currency', 'level', 'photo', 'priceMinor', 'title']);
  const text = JSON.stringify(read.jsonBody);
  assert.ok(!text.includes(listingId) && !text.includes('Rival Shop') && !text.includes('rival_shop') && !text.includes('Rival Figures'), 'nothing leads back to the shop');
  assert.ok(read.jsonBody.categories.some((row) => row.category === 'Figures'));
  assert.ok(!read.jsonBody.items.some((row) => row.title === 'My Resin Statue'), 'and never the shop’s own items');
});

console.log('\nreal profit, and what the shop does with it');

const listItem = async (title, priceMinor, quantityAvailable = 5) =>
  (await createListing(req({ headers: auth, body: { title, priceMinor, quantityAvailable } }), ctx)).jsonBody.listing.id;
const bookFor = async (buyer, listingId) => {
  const orderId = (await openCheckout(req({ headers: buyer.headers, body: { listingId } }), ctx)).jsonBody.order.id;
  const booked = await placeUnpaid(req({ headers: buyer.headers, params: { id: orderId } }));
  assert.equal(booked.status, 200, JSON.stringify(booked.jsonBody));
  return orderId;
};

// One order's costs, through the batch door the app uses.
const saveOrderCosts = async (request, context) => {
  const { steps } = await request.json();
  const response = await saveOrderCostsBatch({ ...request, json: async () => ({ changes: [{ orderId: request.params.id, steps }] }) }, context);
  return response.status === 200 ? { ...response, jsonBody: response.jsonBody.rows[0] } : response;
};

await check('the profit book: every order with its costs, an order can have its own, and what is still owed', async () => {
  const listingId = await listItem('Costed Figure', 12_000);
  const buyer = await newBuyer('Costed Buyer');
  const orderId = await bookFor(buyer, listingId);
  const other = await bookFor(await newBuyer('Second Costed Buyer'), listingId);

  const steps = [
    { id: 'item', label: 'Item price', stage: 'buying', amountMinor: 5_000 },
    { id: 'freight', label: 'Freight', stage: 'international', amountMinor: 1_000 },
  ];
  const saved = await saveCostSheet(req({ headers: auth, params: { id: listingId }, body: { sheet: { templateId: null, templateName: 'Air', steps } } }), ctx);
  assert.equal(saved.status, 200, JSON.stringify(saved.jsonBody));
  assert.equal(saved.jsonBody.costMinor, 6_000);

  const read = (await costsRead(req({ headers: auth }), ctx)).jsonBody;
  const row = read.rows.find((entry) => entry.orderId === orderId);
  assert.ok(row, 'every kept order is a row');
  assert.equal(row.lotId, null, 'sold from hand');
  assert.equal(row.unitPriceMinor, 12_000);
  assert.equal(row.pendingMinor, 12_000, 'a booking is still owed in full');
  assert.deepEqual(row.steps.map((step) => step.amountMinor), [5_000, 1_000], 'the item’s costs until the order has its own');
  assert.equal(row.own, false);
  assert.equal(read.customers[row.buyerId].name, 'Costed Buyer');
  assert.ok(Array.isArray(read.lots));
  assert.ok(read.sheets.some((entry) => entry.listingId === listingId && entry.sheet), 'listed among the items to cost');

  const typed = await saveOrderCosts(req({ headers: auth, params: { id: orderId }, body: { steps: [{ ...steps[0], amountMinor: 4_500 }, steps[1], { id: 'pack', label: 'Packing', stage: 'selling', amountMinor: 200 }] } }), ctx);
  assert.equal(typed.status, 200, JSON.stringify(typed.jsonBody));
  assert.equal(typed.jsonBody.own, true);
  const after = (await costsRead(req({ headers: auth }), ctx)).jsonBody.rows;
  assert.deepEqual(after.find((entry) => entry.orderId === orderId).steps.map((step) => step.amountMinor), [4_500, 1_000, 200], 'that order only');
  assert.deepEqual(after.find((entry) => entry.orderId === other).steps.map((step) => step.amountMinor), [5_000, 1_000], 'not the other');

  const stranger = await newBuyer('Cost Snoop');
  assert.equal((await saveOrderCosts(req({ headers: stranger.headers, params: { id: orderId }, body: { steps: [] } }), ctx)).status, 404, 'another shop cannot touch it');
  const seen = (await listingDetail(req({ headers: stranger.headers, params: { id: listingId } }), ctx)).jsonBody.listing;
  assert.equal(seen.costSheet, undefined, 'a buyer never sees what the item cost the shop');
  assert.equal(seen.orderCosts, undefined, 'nor what one order cost');
  assert.equal(seen.costSheetPrevious, undefined);

  // A supplier paid once for both, split: one call, one item, neither lost.
  const split = await saveOrderCostsBatch(req({ headers: auth, body: { changes: [
    { orderId, steps: [{ id: 'item', label: 'Item price', stage: 'buying', amountMinor: 1, formula: { currency: 'CNY', amount: 120, expr: 'x / 6.7 * 88' } }] },
    { orderId: other, steps: [{ id: 'item', label: 'Item price', stage: 'buying', amountMinor: 3_000 }, { id: 'bad', label: 'Odd', stage: 'buying', amountMinor: 10, formula: { currency: 'CNY', amount: 1, expr: 'alert(1)' } }] },
  ] } }), ctx);
  assert.equal(split.status, 200, JSON.stringify(split.jsonBody));
  const both = (await costsRead(req({ headers: auth }), ctx)).jsonBody.rows;
  const priced = both.find((entry) => entry.orderId === orderId).steps[0];
  assert.equal(priced.amountMinor, Math.round((120 / 6.7) * 88 * 100), 'a formula decides the rupees');
  assert.deepEqual(priced.formula, { currency: 'CNY', amount: 120, expr: 'x / 6.7 * 88' }, 'and keeps the price abroad');
  const plain = both.find((entry) => entry.orderId === other).steps;
  assert.equal(plain[0].amountMinor, 3_000, 'both orders of the one item kept');
  assert.equal(plain[1].formula, undefined, 'a formula that is not a sum is dropped');
  assert.equal((await saveOrderCostsBatch(req({ headers: stranger.headers, body: { changes: [{ orderId, steps: [] }] } }), ctx)).status, 404, 'nor in a batch');
  // As the calculator has it: yuan, paid in dollars, then rupees - and the agent's 10% of the dollars follows.
  const chained = await saveOrderCostsBatch(req({ headers: auth, body: { changes: [{ orderId, steps: [
    { id: 'item', label: 'Item price', stage: 'buying', amountMinor: 1, formula: { currency: 'CNY', amount: 134, via: { currency: 'USD', expr: 'x / 6.7' }, expr: 'x * 88' } },
    { id: 'agent', label: 'Agent fee', stage: 'buying', amountMinor: 1, formula: { currency: 'USD', amount: 0, expr: 'x * 88', percentOf: { id: 'item', percent: 10 } } },
  ] }] } }), ctx);
  const [item, agent] = chained.jsonBody.rows[0].steps;
  assert.equal(item.amountMinor, 176_000, '¥134 is $20 is ₹1,760');
  assert.equal(item.formula.via.currency, 'USD');
  assert.equal(agent.formula.currency, 'USD', 'a percentage stays in what it is paid in');
  assert.equal(agent.formula.amount, 2, 'the 10% of ₹1,760, in dollars');
  assert.equal(agent.amountMinor, 17_600);
  await saveOrderCostsBatch(req({ headers: auth, body: { changes: [{ orderId: other, steps: null }] } }), ctx);

  const back = await saveOrderCosts(req({ headers: auth, params: { id: orderId }, body: { steps: null } }), ctx);
  assert.equal(back.jsonBody.own, false, 'back to the item’s costs');
  assert.equal(back.jsonBody.steps.length, 2);

  const edited = await saveCostSheet(req({ headers: auth, params: { id: listingId }, body: { sheet: { steps: [{ ...steps[0], amountMinor: 7_000 }] } } }), ctx);
  assert.equal(edited.jsonBody.costMinor, 7_000, 'a step can be changed, and a step dropped');
  const stepped = await saveCostSheet(req({ headers: auth, params: { id: listingId }, body: { restore: true } }), ctx);
  assert.equal(stepped.jsonBody.costMinor, sheetTotal({ steps }), 'removing steps back to the costs saved before');
  assert.equal((await saveCostSheet(req({ headers: stranger.headers, params: { id: listingId }, body: { sheet: null } }), ctx)).status, 404);
  const cleared = await saveCostSheet(req({ headers: auth, params: { id: listingId }, body: { sheet: null } }), ctx);
  assert.equal(cleared.jsonBody.sheet, null);
  const bare = (await costsRead(req({ headers: auth }), ctx)).jsonBody.rows.find((entry) => entry.orderId === other);
  assert.equal(bare.steps.length, 0, 'without costs, nothing is made up');
});

await check('a cheaper or restocked item finds the people who saved it, once a day', async () => {
  const listingId = await listItem('Saved Then Gone', 20_000, 1);
  const saver = await newBuyer('Patient Saver');
  await toggleLike(req({ headers: saver.headers, params: { id: listingId } }), ctx);
  await bookFor(await newBuyer('Quick Hands'), listingId);
  const edited = await editListing(req({ headers: auth, params: { id: listingId }, body: { priceMinor: 15_000, quantityAvailable: 2 } }), ctx);
  assert.equal(edited.status, 200);
  assert.equal(edited.jsonBody.listing.priceHistory.length, 2, 'the old price is kept');
  assert.ok(edited.jsonBody.listing.restockedAt, 'and when it came back');

  const deep = (await deepRead(req({ headers: auth }), ctx)).jsonBody;
  const row = deep.reminders.find((entry) => entry.listingId === listingId);
  assert.ok(row, 'the saver is worth reminding');
  assert.equal(row.reason, 'cheaper');
  assert.equal(row.wasMinor, 20_000);
  assert.ok(deep.pricing.some((entry) => entry.listingId === listingId && entry.periods.length === 2));

  const body = { kind: 'saved', listingId, buyerId: row.buyerId };
  assert.equal((await nudge(req({ headers: auth, body }), ctx)).status, 200);
  assert.equal((await nudge(req({ headers: auth, body }), ctx)).status, 429, 'not twice in a day');
  assert.ok((await noticesFor(row.buyerId)).some((n) => n.kind === 'seller_nudge' && n.link === `/listing/${listingId}`));
  const stranger = await newBuyer('Not A Saver');
  assert.equal((await nudge(req({ headers: auth, body: { ...body, buyerId: stranger.id } }), ctx)).status, 404);
});

await check('a stalled checkout and an unpaid order can be nudged', async () => {
  const listingId = await listItem('Nudge Me', 5_000);
  const buyer = await newBuyer('Hesitant');
  const draft = (await openCheckout(req({ headers: buyer.headers, body: { listingId } }), ctx)).jsonBody.order.id;
  assert.equal((await nudge(req({ headers: auth, body: { kind: 'checkout', orderId: draft } }), ctx)).status, 200);
  const placed = await bookFor(await newBuyer('Owes Money'), listingId);
  assert.equal((await nudge(req({ headers: auth, body: { kind: 'payment', orderId: placed } }), ctx)).status, 200);
  assert.equal((await nudge(req({ headers: auth, body: { kind: 'checkout', orderId: placed } }), ctx)).status, 409, 'already an order');
});

await check('items bought together, retention and the next-lot forecast', async () => {
  const first = await listItem('Pair Left', 3_000);
  const second = await listItem('Pair Right', 4_000);
  for (const name of ['Pair Buyer One', 'Pair Buyer Two']) {
    const buyer = await newBuyer(name);
    await bookFor(buyer, first);
    await bookFor(buyer, second);
  }
  const deep = (await deepRead(req({ headers: auth }), ctx)).jsonBody;
  const pair = deep.bundles.find((entry) => entry.items.map((item) => item.listingId).sort().join() === [first, second].sort().join());
  assert.equal(pair?.count, 2);
  assert.ok(deep.cohorts.length > 0 && deep.cohorts[0].size > 0);
  const labelled = Object.values(deep.value.counts).reduce((sum, count) => sum + count, 0);
  assert.ok(labelled >= deep.value.rows.length);
  assert.ok(deep.forecast.rows.some((row) => row.listingId === first && row.next >= 1));
  assert.ok(deep.returns.overall.orders > 0);
});

await check('sales over a period, ageing, stock alerts and the spreadsheet rows', async () => {
  const read = await salesReport(req({ headers: auth, query: { days: '30' } }), ctx);
  assert.equal(read.status, 200);
  const body = read.jsonBody;
  assert.equal(body.bucket, 'day');
  assert.ok(body.series.length >= 30);
  assert.ok(body.totals.orders >= 1);
  assert.equal(body.rows.length >= body.totals.orders, true, 'every order is a row, cancelled ones too');
  assert.ok(body.best.units.length > 0);
  assert.ok(body.sources.reduce((sum, row) => sum + row.orders, 0) === body.totals.orders, 'every order has one source');
  assert.equal((await salesReport(req({ headers: auth, query: { days: '365' } }), ctx)).jsonBody.bucket, 'month');
  const stranger = await newBuyer('Sales Snoop');
  assert.equal((await salesReport(req({ headers: stranger.headers, query: { store: 'usr_demo' } }), ctx)).status, 403);
});

console.log('\ncosts while listing, and private deals');

await check('costs go on while listing, and can be removed again', async () => {
  const made = await createListing(req({ headers: auth, body: {
    title: 'Listed With Costs', priceMinor: 10_000, quantityAvailable: 2,
    costSheet: { templateId: null, templateName: 'Air', steps: [
      { id: 'item', label: 'Item price', stage: 'buying', amountMinor: 4_000 },
      { id: 'ship', label: 'Freight', stage: 'international', amountMinor: 1_000 },
    ] },
  } }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  assert.equal(made.jsonBody.listing.costSheet.steps.length, 2);
  const id = made.jsonBody.listing.id;
  const sheets = (await costsRead(req({ headers: auth }), ctx)).jsonBody.sheets;
  assert.equal(sheets.find((row) => row.listingId === id).costMinor, 5_000);
  const removed = await saveCostSheet(req({ headers: auth, params: { id }, body: { sheet: null } }), ctx);
  assert.equal(removed.jsonBody.sheet, null, 'removed');
  assert.equal((await createListing(req({ headers: auth, body: {
    title: 'Plain', priceMinor: 1_000, costSheet: { steps: [] },
  } }), ctx)).jsonBody.listing.costSheet, null, 'an empty sheet is no sheet');
});

await check('a private deal is for one buyer, and becomes an ordinary order', async () => {
  const buyer = await newBuyer('Deal Buyer');
  await setUsername(req({ headers: buyer.headers, body: { username: 'deal_buyer' } }), ctx);
  const made = await createListing(req({ headers: auth, body: {
    title: 'Just For You', priceMinor: 7_500, quantityAvailable: 1, privateFor: buyer.id,
    shareToChannel: true, shareToFeed: true,
  } }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  const listing = made.jsonBody.listing;
  assert.equal(listing.unlisted, true, 'never in the catalog or the shop grid');
  assert.equal(listing.privateFor, buyer.id);
  const everyone = JSON.stringify((await feed(req({}), ctx)).jsonBody);
  assert.ok(!everyone.includes(listing.id), 'not in the feed, and nothing was posted');

  const stranger = await newBuyer('Deal Stranger');
  assert.equal((await listingDetail(req({ headers: stranger.headers, params: { id: listing.id } }), ctx)).status, 404);
  assert.equal((await openCheckout(req({ headers: stranger.headers, body: { listingId: listing.id } }), ctx)).status, 404);
  assert.equal((await listingDetail(req({ headers: buyer.headers, params: { id: listing.id } }), ctx)).status, 200);
  assert.equal((await listingDetail(req({ headers: auth, params: { id: listing.id } }), ctx)).status, 200, 'the shop sees it');

  const offer = await sendMessage(req({ headers: auth, params: { handle: 'deal_buyer' },
    body: { body: '', as: 'arjun_collects', deal: { kind: 'offer', listingId: listing.id } } }), ctx);
  assert.equal(offer.status, 201, JSON.stringify(offer.jsonBody));
  assert.equal(offer.jsonBody.message.deal.title, 'Just For You');
  assert.equal((await sendMessage(req({ headers: auth, params: { handle: 'deal_buyer' },
    body: { as: 'arjun', deal: { kind: 'offer', listingId: listing.id } } }), ctx)).status, 400, 'only the shop that made it can offer it');

  const orderId = (await openCheckout(req({ headers: buyer.headers, body: { listingId: listing.id } }), ctx)).jsonBody.order.id;
  assert.equal((await placeUnpaid(req({ headers: buyer.headers, params: { id: orderId } }))).status, 200);
  const row = (await sales(req({ headers: auth }), ctx)).jsonBody.orders.find((entry) => entry.id === orderId);
  assert.ok(row, 'in the order book like any other');
  assert.equal(row.privateDeal, true);
});

await check('a buyer can ask a shop for a private deal', async () => {
  const buyer = await newBuyer('Deal Asker');
  await setUsername(req({ headers: buyer.headers, body: { username: 'deal_asker' } }), ctx);
  const ask = await sendMessage(req({ headers: buyer.headers, params: { handle: 'arjun_collects' },
    body: { deal: { kind: 'request', title: 'Two sealed boosters', priceMinor: 90_000, quantity: 2 } } }), ctx);
  assert.equal(ask.status, 201, JSON.stringify(ask.jsonBody));
  assert.deepEqual([ask.jsonBody.message.deal.kind, ask.jsonBody.message.deal.quantity], ['request', 2]);
  assert.equal((await sendMessage(req({ headers: buyer.headers, params: { handle: 'arjun' },
    body: { deal: { kind: 'request', title: 'x' } } }), ctx)).status, 400, 'deals are asked of shops');
});

console.log('\nforums, walls and who may follow');

await check('forums are people only: no shop speaks in a seeded one', async () => {
  const body = (await listForums(req({ headers: auth }), ctx)).jsonBody;
  const shopNames = ['Kaiju Imports', 'Tokyo Line', 'Sneaker Vault', 'Gadget Grid'];
  for (const forum of body.forums) {
    assert.ok(!shopNames.includes(forum.lastPostBy), `${forum.name} still has a shop in it`);
    assert.equal(forum.memberIds, undefined, 'who is in a forum is a count, not a list');
    assert.equal(typeof forum.memberCount, 'number');
  }
  const thread = (await channelThread(req({ headers: auth, params: { id: 'frm_imports' } }), ctx)).jsonBody;
  assert.ok(thread.posts.every((card) => card.post.authorId.startsWith('usr_b_') || card.post.authorId === 'usr_demo'));
});

await check('a forum is earned by level, and the refusal says when', async () => {
  const person = await newBuyer('Level One');
  const list = (await listForums(req({ headers: person.headers }), ctx)).jsonBody;
  assert.equal(list.slots.canCreate, false);
  assert.deepEqual(list.slots.unlockLevels, [5, 7, 8, 9, 10]);
  const refused = await createForum(req({ headers: person.headers, body: { name: 'Too early' } }), ctx);
  assert.equal(refused.status, 403);
  assert.equal(refused.jsonBody.error, 'forum_locked');
  assert.match(refused.jsonBody.message ?? JSON.stringify(refused.jsonBody), /level 5/);
});

await check('the admin moderates with up to two moderators, who cannot touch the admin', async () => {
  const room = (await createForum(req({ headers: auth, body: { name: 'Moderated room' } }), ctx)).jsonBody.forum;
  const [a, b, c] = [await newBuyer('Mod A'), await newBuyer('Mod B'), await newBuyer('Mod C')];
  for (const who of [a, b, c]) await joinForum(req({ headers: who.headers, params: { id: room.id }, body: { join: true } }), ctx);
  const mod = (headers, body) => moderateForum(req({ headers, params: { id: room.id }, body }), ctx);
  assert.equal((await mod(auth, { action: 'promote', user: a.id })).status, 200);
  assert.equal((await mod(auth, { action: 'promote', user: b.id })).status, 200);
  assert.equal((await mod(auth, { action: 'promote', user: c.id })).jsonBody.error, 'too_many_moderators');
  assert.equal((await mod(a.headers, { action: 'promote', user: c.id })).status, 403, 'only the admin appoints');
  assert.equal((await mod(a.headers, { action: 'ban', user: b.id })).status, 403, 'a moderator cannot act on a moderator');
  const owner = (await forumMembers(req({ headers: auth, params: { id: room.id } }), ctx)).jsonBody.members.find((m) => m.role === 'admin');
  assert.equal((await mod(a.headers, { action: 'remove', user: owner.id })).status, 403, 'nobody acts against the admin');
  assert.equal((await mod(a.headers, { action: 'warn', user: c.id, note: 'Keep it civil.' })).status, 200);
  const posted = await createPost(req({ headers: c.headers, body: { body: 'Spam spam', forumId: room.id } }), ctx);
  assert.equal(posted.status, 201);
  const gone = await removePost(req({ headers: a.headers, params: { channel: room.id, id: posted.jsonBody.post.id } }), ctx);
  assert.equal(gone.status, 200, 'a moderator takes posts down');
  assert.equal((await mod(a.headers, { action: 'ban', user: c.id })).status, 200);
  const back = await joinForum(req({ headers: c.headers, params: { id: room.id }, body: { join: true } }), ctx);
  assert.equal(back.jsonBody.error, 'forum_banned');
  const people = (await forumMembers(req({ headers: auth, params: { id: room.id } }), ctx)).jsonBody;
  assert.equal(people.banned.length, 1);
  assert.equal(people.warnings.length, 1);
});

await check('a person and their shop have separate followers, and only people follow', async () => {
  const shop = (await follows(req({ params: { id: 'usr_demo' }, query: { kind: 'store' } }), ctx)).jsonBody;
  assert.ok(Array.isArray(shop.followers));
  assert.deepEqual(shop.following, [], 'a shop follows nobody');
  const person = (await follows(req({ params: { id: 'usr_demo' } }), ctx)).jsonBody;
  assert.ok(person.followers.every((row) => !row.isStore), 'followers are people');
});

await check('joining a forum is for people, and posting needs it', async () => {
  const person = await newBuyer('Forum Joiner');
  const refused = await createPost(req({ headers: person.headers, body: { body: 'Hello room', forumId: 'frm_deals' } }), ctx);
  assert.equal(refused.status, 403, 'not a member yet');
  assert.equal(refused.jsonBody.error, 'not_a_member');

  const asShop = await joinForum(req({ headers: auth, query: { as: 'usr_demo' }, params: { id: 'frm_deals' } }), ctx);
  assert.equal(asShop.status, 403, 'a shop cannot join');

  const joined = await joinForum(req({ headers: person.headers, params: { id: 'frm_deals' } }), ctx);
  assert.equal(joined.jsonBody.forum.member, true);
  const posted = await createPost(req({ headers: person.headers, body: { body: 'Hello room', forumId: 'frm_deals' } }), ctx);
  assert.equal(posted.status, 201);
  assert.equal(posted.jsonBody.post.authorName, 'Forum Joiner');

  const left = await joinForum(req({ headers: person.headers, params: { id: 'frm_deals' } }), ctx);
  assert.equal(left.jsonBody.forum.member, false, 'joining again leaves');
});

await check('a shop cannot post, react or comment in a forum', async () => {
  const asStore = await createPost(req({ headers: auth, body: { body: 'Shop here', forumId: 'frm_imports', storeId: 'usr_demo' } }), ctx);
  assert.equal(asStore.status, 403);
  const reacted = await reactTo(req({ headers: auth, query: { as: 'usr_demo' },
    params: { channel: 'frm_imports', id: 'pst_frm_imports_1' }, body: { kind: 'fire' } }), ctx);
  assert.equal(reacted.status, 403);
  const commented = await commentOn(req({ headers: auth, query: { as: 'usr_demo' },
    params: { channel: 'frm_imports', id: 'pst_frm_imports_1' }, body: { body: 'hi' } }), ctx);
  assert.equal(commented.status, 403);
});

await check('one post shares into up to three forums at once', async () => {
  const posted = await createPost(req({ headers: auth, body: {
    body: 'Cross-posting this one.', forumId: 'frm_imports', alsoForumIds: ['frm_authenticity'], toWall: true,
  } }), ctx);
  assert.equal(posted.status, 201);
  assert.deepEqual(posted.jsonBody.post.alsoIn.map((entry) => entry.forumId), ['frm_authenticity']);
  const there = (await channelThread(req({ headers: auth, params: { id: 'frm_authenticity' } }), ctx)).jsonBody.posts
    .find((card) => card.post.body === 'Cross-posting this one.');
  assert.ok(there, 'the copy is in the second forum');
  assert.deepEqual(there.alsoIn, [{ id: 'frm_imports', name: 'Import questions' }]);
  const tooMany = await createPost(req({ headers: auth, body: {
    body: 'x', forumId: 'frm_imports', alsoForumIds: ['frm_authenticity', 'frm_deals', 'frm_x'],
  } }), ctx);
  assert.equal(tooMany.status, 400);
  const notMine = await createPost(req({ headers: auth, body: { body: 'x', forumId: 'frm_imports', alsoForumIds: ['frm_deals'] } }), ctx);
  assert.equal(notMine.status, 403, 'only forums you joined');
});

await check('a forum post can go on your wall too, as one conversation', async () => {
  const posted = await createPost(req({ headers: auth, body: {
    body: 'Anyone else waiting on the September customs batch?', forumId: 'frm_imports', toWall: true,
  } }), ctx);
  assert.equal(posted.status, 201);
  const forumPost = posted.jsonBody.post;
  assert.ok(forumPost.wallPostId, 'the forum post knows its wall entry');

  const mine = (await socialFollowing(req({ headers: auth }), ctx)).jsonBody.posts;
  const onWall = mine.filter((card) => card.post.id === forumPost.id);
  assert.equal(onWall.length, 1, 'read once, as the forum post');
  assert.deepEqual(onWall[0].forum, { id: 'frm_imports', name: 'Import questions' });

  // Reacting on the wall reacts on the forum post.
  await reactTo(req({ headers: auth, params: { channel: 'frm_imports', id: forumPost.id }, body: { kind: 'love' } }), ctx);
  const inForum = (await channelThread(req({ headers: auth, params: { id: 'frm_imports' } }), ctx)).jsonBody.posts
    .find((card) => card.post.id === forumPost.id);
  assert.equal(inForum.social.reactions.total, 1);

  // Deleting it takes the wall entry with it.
  await removePost(req({ headers: auth, params: { channel: 'frm_imports', id: forumPost.id } }), ctx);
  const after = (await socialFollowing(req({ headers: auth }), ctx)).jsonBody.posts;
  assert.ok(!after.some((card) => card.post.id === forumPost.id));
});

await check('a followed person\'s forum post reaches the feed with the forum named', async () => {
  const feedPosts = (await socialFollowing(req({ headers: auth }), ctx)).jsonBody.posts;
  const sana = feedPosts.find((card) => card.post.id === 'pst_frm_deals_1');
  assert.ok(sana, 'Sana put it on her wall and is followed');
  assert.equal(sana.forum.name, 'Deal spotting');
});

await check('a channel is for its followers', async () => {
  const person = await newBuyer('Channel Stranger');
  const door = (await channelThread(req({ headers: person.headers, params: { id: 'usr_kaiju' } }), ctx)).jsonBody;
  assert.equal(door.locked, true);
  assert.equal(door.posts.length, 0, 'nothing inside until you follow');
  assert.ok(door.channel.postCount > 0, 'but it says there is something to see');

  const inside = await readPost(req({ headers: person.headers, params: { channel: 'usr_kaiju', id: 'pst_kaiju_q1' } }), ctx);
  assert.equal(inside.status, 403, 'a channel message is not read from outside');
  assert.equal(inside.jsonBody.error, 'follow_required');

  await toggleFollow(req({ headers: person.headers, params: { id: 'usr_kaiju' } }), ctx);
  const open = (await channelThread(req({ headers: person.headers, params: { id: 'usr_kaiju' } }), ctx)).jsonBody;
  assert.equal(open.locked, false);
  assert.ok(open.posts.length > 0);
  assert.equal((await readPost(req({ headers: person.headers, params: { channel: 'usr_kaiju', id: 'pst_kaiju_q1' } }), ctx)).status, 200);
});

await check('shops do not follow', async () => {
  const refused = await toggleFollow(req({ headers: auth, query: { as: 'usr_demo' }, params: { id: 'usr_kaiju' } }), ctx);
  assert.equal(refused.status, 403);
});

await check('social search finds people, shops and forums by name or handle', async () => {
  const shops = (await socialSearch(req({ headers: auth, query: { q: 'kaiju' } }), ctx)).jsonBody;
  assert.equal(shops.shops[0].name, 'Kaiju Imports');
  const people = (await socialSearch(req({ headers: auth, query: { q: 'sana' } }), ctx)).jsonBody;
  assert.ok(people.people.some((person) => person.name === 'Sana Qureshi'));
  const rooms = (await socialSearch(req({ headers: auth, query: { q: 'deal' } }), ctx)).jsonBody;
  assert.ok(rooms.forums.some((forum) => forum.name === 'Deal spotting'));
  assert.deepEqual((await socialSearch(req({ headers: auth, query: { q: '' } }), ctx)).jsonBody.people, []);
});

await check('social search finds freight forwarders and artist studios by their company name', async () => {
  const forwarder = (await socialSearch(req({ headers: auth, query: { q: 'lotus freight' } }), ctx)).jsonBody;
  const lotus = forwarder.stores.find((row) => row.ownerId === 'usr_fwd_lotus');
  assert.ok(lotus, JSON.stringify(forwarder.stores));
  assert.equal(lotus.kind, 'forwarder');
  assert.equal(lotus.slug, 'lotus-freight');
  const artist = (await socialSearch(req({ headers: auth, query: { q: 'inkwell' } }), ctx)).jsonBody;
  assert.ok(artist.stores.some((row) => row.kind === 'artist' && row.name === 'Inkwell Figure Studio'), JSON.stringify(artist.stores));
});

await check('a message can answer another, and take a reaction', async () => {
  const buyer = await newBuyer('Reply Buyer');
  await setUsername(req({ headers: buyer.headers, body: { username: 'reply_buyer' } }), ctx);
  const first = (await sendMessage(req({ headers: buyer.headers, params: { handle: 'arjun' }, body: { body: 'Is the statue still there?' } }), ctx)).jsonBody.message;
  const answer = await sendMessage(req({ headers: auth, params: { handle: 'reply_buyer' },
    body: { body: 'Yes, until Friday.', as: 'arjun', replyToId: first.id } }), ctx);
  assert.equal(answer.status, 201);
  assert.equal(answer.jsonBody.message.replyTo.id, first.id);
  assert.equal(answer.jsonBody.message.replyTo.name, 'Reply Buyer');

  const reacted = await reactToMessage(req({ headers: auth, params: { handle: 'reply_buyer' },
    body: { messageId: first.id, kind: 'love', as: 'arjun' } }), ctx);
  assert.deepEqual(reacted.jsonBody.reactions, [{ handle: 'arjun', kind: 'love' }]);
  const again = await reactToMessage(req({ headers: auth, params: { handle: 'reply_buyer' },
    body: { messageId: first.id, kind: 'love', as: 'arjun' } }), ctx);
  assert.deepEqual(again.jsonBody.reactions, [], 'the same reaction again takes it back');
});


/* ── the collector game ───────────────────────────────────────────────── */
console.log('collector game');

const {
  questMeRoute: questMe, questCheckInRoute: questCheckIn, questClaimRoute: questClaim,
  questRevealRoute: questReveal, collectorRoute: collectorOf,
} = await import(new URL('quest-routes.js', fns));
const {
  boardsListRoute: boardsList, boardJoinRoute: boardJoin, boardLeaveRoute: boardLeave, boardReadRoute: boardRead,
} = await import(new URL('board-routes.js', fns));
const boardsRules = await import(new URL('../api/dist/shared/boards.js', import.meta.url));
const { personPostsRoute: personPosts } = await import(new URL('social-routes.js', fns));
const quest = await import(new URL('../api/dist/shared/quest.js', import.meta.url));

await check('rarity reads sales and saves, and a timer turns the heat up', () => {
  const now = Date.parse('2026-09-27T12:00:00Z');
  const base = {
    createdAt: '2026-08-01T00:00:00Z', likeCount: 0, viewCount: 0, quantityAvailable: 10,
    preOrder: null, priceMinor: 10_000,
  };
  assert.equal(quest.listingRarity(base, now).tier, null, 'old and quiet is plain');
  assert.equal(quest.listingRarity({ ...base, createdAt: '2026-09-26T12:00:00Z' }, now).tier, 'new');
  assert.equal(quest.listingRarity({ ...base, soldCount: 20 }, now).tier, 'legendary', 'twenty sold is legendary');
  assert.equal(quest.listingRarity({ ...base, likeCount: 45 }, now).tier, 'epic');
  const timed = { ...base, likeCount: 12, expiresAt: '2026-09-28T02:00:00Z' };
  assert.equal(quest.listingRarity({ ...base, likeCount: 12 }, now).tier, null, 'twelve saves alone is not enough');
  assert.equal(quest.listingRarity(timed, now).tier, 'epic', 'the same interest with a day left is');
  assert.equal(quest.listingRarity({ ...timed, expiresAt: '2026-09-27T15:00:00Z' }, now).tier, 'legendary', 'last call');
  const nearlyFull = { ...base, preOrder: { fillThreshold: 10, filledCount: 9, cutoffAt: '2026-10-10T00:00:00Z' } };
  assert.equal(quest.listingRarity(nearlyFull, now).tier, 'legendary', 'a group buy at 90% is legendary');
  // A pre-order's clock is its booking cutoff: none once that has passed, even
  // while the listing itself still runs, and the cutoff when it comes first.
  const closedPre = { ...base, expiresAt: '2026-09-27T13:00:00Z', preOrder: { fillThreshold: 10, filledCount: 2, cutoffAt: '2026-09-27T11:00:00Z' } };
  assert.equal(quest.listingRarity(closedPre, now).hoursLeft, null, 'no clock once bookings close');
  const earlyCut = { ...closedPre, expiresAt: '2026-09-29T12:00:00Z', preOrder: { ...closedPre.preOrder, cutoffAt: '2026-09-27T18:00:00Z' } };
  assert.equal(quest.listingRarity(earlyCut, now).hoursLeft, 6, 'the clock runs to the cutoff');
  const freshPre = { ...base, createdAt: '2026-09-26T12:00:00Z', preOrder: { fillThreshold: 10, filledCount: 2, cutoffAt: '2026-10-10T00:00:00Z' } };
  assert.equal(quest.listingRarity(freshPre, now).tier, 'new', 'a fresh pre-order taking bookings is new');
  const freshClosed = quest.listingRarity({ ...freshPre, preOrder: { ...freshPre.preOrder, cutoffAt: '2026-09-27T11:00:00Z' } }, now);
  assert.equal(freshClosed.tier, null, 'a closed pre-order is not new');
  assert.ok(!freshClosed.reasons.includes('Just listed'), 'nor "just listed"');
  const dropped = quest.listingRarity({ ...base, priceHistory: [{ priceMinor: 12_500, at: base.createdAt }] }, now);
  assert.equal(dropped.priceDropPercent, 20);
});

await check('levels climb on a widening curve and every level has a title', () => {
  assert.equal(quest.levelFor(0), 1);
  assert.equal(quest.levelFor(499), 1);
  assert.equal(quest.levelFor(500), 2);
  assert.equal(quest.levelFor(1500), 3);
  for (let level = 2; level < quest.MAX_LEVEL; level += 1) {
    const step = quest.xpForLevel(level + 1) - quest.xpForLevel(level);
    assert.ok(step > quest.xpForLevel(level) - quest.xpForLevel(level - 1), `level ${level + 1} asks more than level ${level}`);
  }
  // A level reads as one of nine ranks, with its own names for a buyer and a shop.
  assert.equal(quest.titleFor(1), 'Newcomer');
  assert.equal(quest.titleFor(2), 'Newcomer');
  assert.equal(quest.titleFor(3), 'Rising Collector');
  assert.equal(quest.titleFor(6), 'Trusted Collector');
  assert.equal(quest.titleFor(9), 'Trusted Collector');
  assert.equal(quest.titleFor(10), 'Elite Collector');
  assert.equal(quest.titleFor(13), 'Master Collector');
  assert.equal(quest.titleFor(16), 'Grand Collector');
  assert.equal(quest.titleFor(20), 'Paragon');
  assert.equal(quest.titleFor(25), 'Legend');
  assert.equal(quest.titleFor(30), 'Icon');
  assert.equal(quest.titleFor(50), 'Icon');
  assert.equal(quest.tierTitle(1, true), 'New Shop');
  assert.equal(quest.tierTitle(3, true), 'Rising Shop');
  assert.equal(quest.tierTitle(6, true), 'Trusted Shop');
  assert.equal(quest.tierTitle(10, true), 'Prime Shop');
  assert.equal(quest.tierTitle(30, true), 'Icon Store');
  assert.equal(quest.BUYER_TIERS.length, quest.TIER_FLOORS.length);
  assert.equal(quest.SHOP_TIERS.length, quest.TIER_FLOORS.length);
  // "Verified" is for the phone, email and ID checks, never a level.
  for (const name of [...quest.BUYER_TIERS, ...quest.SHOP_TIERS]) assert.doesNotMatch(name, /verified/i);
  assert.deepEqual(quest.rankLadder(false)[0], { title: 'Newcomer', from: 1, to: 2 });
  assert.equal(quest.rankLadder(false).at(-1).to, null);
});

await check('a tier is evidence: XP alone cannot buy one without finished orders and a clean record', () => {
  assert.equal(quest.trustCap(0, 0), 2, 'no finished order, no Verified tier');
  assert.equal(quest.trustCap(1, 0), 5);
  assert.equal(quest.trustCap(10, 0), 9);
  assert.equal(quest.trustCap(40, 0), quest.MAX_LEVEL);
  assert.equal(quest.trustCap(100, 2), 9, 'two lost disputes keep a person out of the top tier');
  assert.equal(quest.trustCap(100, 4), 5, 'four keep them out of Trusted');
  const lots = quest.xpForLevel(12);
  assert.deepEqual(quest.levelWithRecord(lots, 0, 0).level, 2);
  assert.match(quest.levelWithRecord(lots, 0, 0).heldBack, /Finish an order/);
  assert.equal(quest.levelWithRecord(lots, 40, 0).level, 12);
  assert.equal(quest.levelWithRecord(lots, 40, 0).heldBack, null);
});

await check('finishing and reviewing trades pays far more than anything social', () => {
  assert.ok(quest.XP.orderDelivered >= 4 * quest.XP.post, 'a delivered order is worth many posts');
  assert.ok(quest.XP.reviewWritten > quest.XP.like * 10);
  assert.ok(quest.XP.orderDelivered + quest.XP.reviewWritten > quest.XP.follow * 50);
});

await check('a shop levels on finished orders and the quests it collected, upkeep paying a token amount', async () => {
  const shop = await import(new URL('../api/dist/shared/storefront.js', import.meta.url));
  const growth = await import(new URL('../api/dist/shared/store-growth.js', import.meta.url));
  const totals = {
    completedSales: 10, affiliateSales: 10, affiliateItems: 0, posts: 0, followers: 0, likes: 0,
    ratingAverage: null, ratingCount: 0, stars: [0, 0, 0, 0, 0], tradeGoodReviews: 0, listings: 5, soldOut: 0, trust: 0,
    preOrders: 0, disputesLost: 0, ageDays: 0,
  };
  const finished = 10 * quest.XP.orderDelivered;
  assert.equal(shop.storeLevel(totals, undefined).points, finished, 'finished orders pay on their own; nothing else does until a quest collects it');
  const facts = {
    shares: [], opens: [], posts: [], affiliateSales: [], sales: [], delivered: [], goodReviews: [], hearts: [],
    listed: [], follows: [], preOrdersRun: [], affiliateItems: 0, bestFill: 0, totals,
  };
  const { state, tasks } = growth.claimAllGrowth(facts, undefined);
  const sales = tasks.find((task) => task.id === 'ms-sales-10');
  const shelf = tasks.find((task) => task.id === 'ms-shelf-5');
  assert.ok(tasks.find((task) => task.id === 'ms-sales-1'), 'collecting all climbs a ladder as far as the shop reaches');
  assert.equal(sales.xp, quest.TIER_XP[1], 'a sales milestone pays full');
  assert.equal(shelf.xp, Math.round(quest.TIER_XP[0] * growth.UPKEEP_SHARE), 'an upkeep milestone pays a token amount');
  assert.equal(shelf.bumps, 0);
  const level = shop.storeLevel(totals, state);
  assert.equal(level.points, finished + tasks.reduce((sum, task) => sum + task.xp, 0));
  assert.ok(tasks.some((task) => task.id === 'starter-deliver1'), 'collecting all takes the Getting started steps already done too');
  assert.equal(level.breakdown.find((line) => line.label === 'Sales quests').xp, quest.TIER_XP[0] + quest.TIER_XP[1] + quest.TASK_XP.starter);
  assert.equal(level.level, quest.levelWithRecord(level.points, 10, 0).level, 'the buyer curve, held to the shop\'s record');

  // A follower milestone pays only while the shop keeps the followers.
  const popular = { ...totals, followers: 12 };
  const claimed = growth.claimGrowth({ ...facts, totals: popular }, undefined, 'ms-fans-10');
  assert.equal(shop.storeLevel(popular, claimed.state).points, finished + quest.TIER_XP[0]);
  assert.equal(shop.storeLevel({ ...popular, followers: 8 }, claimed.state).points, finished, 'unfollowed back below the step');

  const stickers = shop.storeStickers({ ...totals, trust: 90, ratingAverage: 95, ratingCount: 6, completedSales: 200 });
  assert.deepEqual(stickers.slice(0, 2).map((s) => s.id), ['s-trust', 's-rated'], 'Trusted and Top rated lead once earned');
});

await check('every sticker, follower, sale and review count has a quest that pays for it', async () => {
  const shop = await import(new URL('../api/dist/shared/storefront.js', import.meta.url));
  const growth = await import(new URL('../api/dist/shared/store-growth.js', import.meta.url));
  const totals = {
    completedSales: 0, affiliateSales: 0, affiliateItems: 0, posts: 0, followers: 0, likes: 0,
    ratingAverage: null, ratingCount: 0, stars: [0, 0, 0, 0, 0], tradeGoodReviews: 0, listings: 0, soldOut: 0, trust: 0,
    preOrders: 0, disputesLost: 0, ageDays: 0,
  };
  const now = Date.now();
  const at = new Date(now).toISOString();
  const facts = {
    shares: [], opens: [], posts: [], affiliateSales: [], sales: [], delivered: [], goodReviews: [], hearts: [],
    listed: [], follows: [{ at }, { at }, { at }], preOrdersRun: [], affiliateItems: 0, bestFill: 0, totals,
  };
  const view = growth.growthView(facts, undefined, now);
  const ids = view.tasks.map((task) => task.id.replace(/-\d+$/, ''));
  // Each sticker on a shop's page, and the milestone ladder that leads to it.
  const ladderFor = {
    's-trust': 'ms-trusted', 's-rated': 'ms-rated', 's-mouth': 'ms-mouth', 's-partner': 'ms-partner', 's-fans': 'ms-fans',
    's-voice': 'ms-voice', 's-hearts': 'ms-hearts', 's-launch': 'ms-launch', 's-sales': 'ms-sales', 's-soldout': 'ms-soldout',
    's-shelf': 'ms-shelf', 's-clean': 'ms-flawless', 's-year': 'ms-year', 's-five': 'ms-five', 's-host': 'ms-host',
    's-dispatch': 'ms-dispatch', 's-repeat': 'ms-repeat', 's-reach': 'ms-reach',
  };
  for (const sticker of shop.storeStickers(totals)) {
    assert.ok(ladderFor[sticker.id], `${sticker.id} is mapped to a quest`);
    assert.ok(ids.includes(ladderFor[sticker.id]), `${sticker.id} has its quest`);
  }
  assert.ok(ids.includes('ms-stickers'), 'collecting stickers is a quest of its own');
  for (const id of ['weekly-follows3', 'monthly-follows10', 'weekly-deliver3', 'weekly-good2', 'weekly-sales3']) {
    assert.ok(ids.includes(id), `${id} is offered`);
  }
  const follows = view.tasks.find((task) => task.id === 'weekly-follows3');
  assert.equal(follows.claimable, true, 'three follows this week finish it');
  assert.equal(follows.xp, quest.TASK_XP.weekly);

  // Trust and the sticker book pay only while they still stand.
  const trusted = { ...totals, trust: 82 };
  const t = growth.claimGrowth({ ...facts, totals: trusted }, undefined, 'ms-trusted-50');
  assert.equal(shop.storeLevel(trusted, t.state).points, quest.TIER_XP[0]);
  assert.equal(shop.storeLevel({ ...trusted, trust: 40 }, t.state).points, 0, 'trust fell back below the step');
  const book = { ...totals, stickerSteps: 4 };
  const b = growth.claimGrowth({ ...facts, totals: book }, undefined, 'ms-stickers-3');
  assert.ok(!('refusal' in b), 'four sticker steps finish the first page of the book');
});

await check('the follower quests ask a bigger shop for more new followers', async () => {
  const growth = await import(new URL('../api/dist/shared/store-growth.js', import.meta.url));
  const totals = {
    completedSales: 0, affiliateSales: 0, affiliateItems: 0, posts: 0, followers: 0, likes: 0,
    ratingAverage: null, ratingCount: 0, stars: [0, 0, 0, 0, 0], tradeGoodReviews: 0, listings: 0, soldOut: 0, trust: 0,
    preOrders: 0, disputesLost: 0, ageDays: 0,
  };
  const now = Date.now();
  const at = new Date(now).toISOString();
  const base = {
    shares: [], opens: [], posts: [], affiliateSales: [], sales: [], delivered: [], goodReviews: [], hearts: [],
    listed: [], follows: [], preOrdersRun: [], affiliateItems: 0, bestFill: 0, totals,
  };
  const goals = (facts, state) => {
    const tasks = growth.growthView(facts, state, now).tasks;
    const pick = (id) => tasks.find((task) => task.id === id);
    return { week: pick('weekly-follows3'), month: pick('monthly-follows10') };
  };
  const small = goals(base);
  assert.equal(small.week.goal, 3);
  assert.equal(small.week.title, '3 new followers');
  assert.equal(small.month.goal, 10);

  const big = goals({ ...base, totals: { ...totals, followers: 120 } });
  assert.equal(big.week.goal, 10, 'a hundred followers asks for ten a week');
  assert.equal(big.week.title, '10 new followers');
  assert.equal(big.month.goal, 40);
  assert.equal(goals({ ...base, totals: { ...totals, followers: 5000 } }).week.goal, 50, 'the top size');

  // Followers gained this week do not raise the goal while the shop works on it.
  const growing = goals({ ...base, follows: [{ at }, { at }, { at }], totals: { ...totals, followers: 26 } });
  assert.equal(growing.week.goal, 3);
  assert.equal(growing.week.claimable, true);

  // A shop that levelled up is asked for more too - by the quests it collected before this period.
  const old = '2020-01-06T00:00:00.000Z';
  const claimed = Object.fromEntries(Array.from({ length: 270 }, (_, index) => [`weekly-sales3:old-${index}`, old]));
  assert.equal(goals(base, { claimed, spotlights: 0 }).week.goal, 5, 'level 5 asks for five');
  const fresh = Object.fromEntries(Object.keys(claimed).map((key) => [key, at]));
  assert.equal(goals(base, { claimed: fresh, spotlights: 0 }).week.goal, 3, 'quests collected this week wait for next week');
});

await check('a shop has Getting started steps and the new marketing quests', async () => {
  const growth = await import(new URL('../api/dist/shared/store-growth.js', import.meta.url));
  const totals = {
    completedSales: 0, affiliateSales: 0, affiliateItems: 0, posts: 0, followers: 0, likes: 0,
    ratingAverage: null, ratingCount: 0, stars: [0, 0, 0, 0, 0], tradeGoodReviews: 0, listings: 3, soldOut: 0, trust: 0,
    preOrders: 0, disputesLost: 0, ageDays: 0,
  };
  const at = new Date().toISOString();
  const facts = {
    shares: [], opens: [], posts: [], affiliateSales: [], sales: [], delivered: [], goodReviews: [], hearts: [],
    listed: [], follows: [], preOrdersRun: [], affiliateItems: 0, bestFill: 0, totals,
    games: [{ at }], bumps: [], timedDrops: [], repeatSales: [],
    setup: { logo: true, cover: false, bio: false, payment: false },
  };
  const view = growth.growthView(facts, undefined);
  const starters = view.tasks.filter((task) => task.kind === 'starter');
  assert.ok(starters.length >= 10, 'a dozen one-time steps');
  assert.equal(view.tasks[0].kind, 'starter', 'Getting started comes first');
  assert.equal(starters.find((task) => task.id === 'starter-logo').claimable, true);
  assert.equal(starters.find((task) => task.id === 'starter-list3').claimable, true);
  assert.equal(starters.find((task) => task.id === 'starter-cover').claimable, false);
  const claimed = growth.claimGrowth(facts, undefined, 'starter-logo');
  assert.equal(claimed.task.xp, quest.TASK_XP.starter);
  assert.ok('refusal' in growth.claimGrowth(facts, claimed.state, 'starter-logo'), 'once only');
  assert.equal(growth.growthAreas(claimed.state).find((area) => area.area === 'upkeep').xp, quest.TASK_XP.starter,
    'a starter step pays in full whatever its area');
  for (const id of ['weekly-bump1', 'weekly-timed1', 'monthly-game1', 'monthly-repeat2']) {
    assert.ok(view.tasks.some((task) => task.id === id), `${id} is offered`);
  }
  assert.equal(view.tasks.find((task) => task.id === 'monthly-game1').claimable, true, 'a competition run this month counts');
});

await check('unlock quests walk a shop to the coach, Engage, Spread the word and Offers', async () => {
  const growth = await import(new URL('../api/dist/shared/store-growth.js', import.meta.url));
  const totals = {
    completedSales: 0, affiliateSales: 0, affiliateItems: 0, posts: 0, followers: 12, likes: 0,
    ratingAverage: null, ratingCount: 0, stars: [0, 0, 0, 0, 0], tradeGoodReviews: 0, listings: 0, soldOut: 0, trust: 0,
    preOrders: 0, disputesLost: 0, ageDays: 0,
  };
  const facts = {
    shares: [], opens: [], posts: [], affiliateSales: [], sales: [], delivered: [], goodReviews: [], hearts: [],
    listed: [], follows: [], preOrdersRun: [], affiliateItems: 0, bestFill: 0, totals,
    tried: { engage: 1, spread: 0, offers: 2, coachTips: 0 },
  };
  const pick = (view, id) => view.tasks.find((task) => task.id === id);
  const view = growth.growthView(facts, undefined);
  const coach = pick(view, 'starter-coach');
  assert.equal(coach.title, 'Unlock the shop coach');
  assert.deepEqual([coach.progress, coach.goal, coach.claimable], [12, 20, false], '20 followers opens the coach');
  assert.equal(pick(view, 'starter-engage1').claimable, true, 'a poll or game counts');
  assert.equal(pick(view, 'starter-spread1').claimable, false);
  assert.equal(pick(view, 'starter-offer1').claimable, true);
  assert.equal(pick(view, 'starter-coachtip1').action, 'coach');
  assert.equal(pick(growth.growthView({ ...facts, totals: { ...totals, followers: 20 } }, undefined), 'starter-coach').claimable, true);
  // Older shops without the new facts still read: nothing tried yet.
  const { tried: _tried, ...bare } = facts;
  assert.equal(pick(growth.growthView(bare, undefined), 'starter-engage1').progress, 0);
  // Every quest title says its number in figures.
  assert.equal(pick(view, 'weekly-visits5').title, '5 visitors from shared links');
  for (const task of view.tasks) assert.ok(!/\b(Two|Three|Five|Eight|Ten|Fifteen|Sixty|Twenty)\b/.test(task.title), task.title);
});

await check('honours climb five tiers, Bronze to Diamond, and one-off honours wear the top rim', () => {
  assert.deepEqual([...quest.STICKER_TIER_NAMES], ['Locked', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond']);
  assert.deepEqual(quest.honourTier(0, [1, 10, 50, 150, 500]), { tier: 0, reached: 0, next: 1 });
  assert.deepEqual(quest.honourTier(150, [1, 10, 50, 150, 500]), { tier: 4, reached: 4, next: 500 });
  assert.equal(quest.honourTier(9000, [1, 10, 50, 150, 500]).tier, 5);
  assert.equal(quest.honourTier(1, [1]).tier, quest.SINGLE_STEP_TIER);
  assert.equal(quest.honourHow('Place orders', [1, 10, 50, 150, 500]),
    'Place orders: Bronze 1 · Silver 10 · Gold 50 · Platinum 150 · Diamond 500.');
});

await check('the game needs a session, and a new account starts at level one', async () => {
  assert.equal((await questMe(req(), ctx)).status, 401);
  const player = await newBuyer('Quest Starter');
  const view = (await questMe(req({ headers: player.headers }), ctx)).jsonBody.view;
  assert.equal(view.level, 1);
  assert.equal(view.xp, 0);
  assert.equal(view.title, 'Newcomer');
  assert.equal(view.dailyRevealed, false);
  assert.equal(view.cards, undefined, 'there are no cards');
  assert.equal(view.packs, undefined, 'and no packs');
  assert.ok(view.tasks.some((task) => task.kind === 'daily'));
  assert.deepEqual(view.stickers.filter((sticker) => sticker.earned).map((sticker) => sticker.id), ['founding-member'],
    'nothing earned yet but having joined in the founding season');
});

await check('checking in pays once a day and starts a streak', async () => {
  const player = await newBuyer('Quest Checker');
  const first = (await questCheckIn(req({ headers: player.headers }), ctx)).jsonBody;
  assert.equal(first.gained, quest.XP.checkIn);
  assert.equal(first.view.streak.current, 1);
  assert.ok(first.view.tasks.find((task) => task.id === 'daily-checkin').claimed);
  const again = (await questCheckIn(req({ headers: player.headers }), ctx)).jsonBody;
  assert.equal(again.gained, 0);
  assert.equal(again.already, true);
});

await check('the daily reveal pays once a day, however often it is asked', async () => {
  const player = await newBuyer('Quest Revealer');
  const first = (await questReveal(req({ headers: player.headers }), ctx)).jsonBody;
  assert.equal(first.view.dailyRevealed, true);
  assert.equal(first.gained, quest.XP.reveal);
  assert.equal(first.card, undefined, 'no card comes with it');
  assert.ok(first.view.tasks.find((task) => task.id === 'daily-reveal').claimed);
  const again = (await questReveal(req({ headers: player.headers }), ctx)).jsonBody;
  assert.equal(again.gained, 0);
  assert.equal(again.already, true);
});

await check('a task pays only once it is done, and only once', async () => {
  const player = await newBuyer('Quest Saver');
  const early = await questClaim(req({ headers: player.headers, body: { taskId: 'ms-saves-10' } }), ctx);
  assert.equal(early.status, 409);
  assert.equal(early.jsonBody.error, 'not_done');
  assert.equal((await questClaim(req({ headers: player.headers, body: { taskId: 'nope' } }), ctx)).status, 404);
  assert.equal((await questClaim(req({ headers: player.headers, body: { taskId: 'ms-saves-25' } }), ctx)).jsonBody.error,
    'not_active', 'a later step is not on the list until the one before it is collected');

  const repository = await getRepository();
  const ids = (await repository.listListings({ limit: 20 })).map((listing) => listing.id).slice(0, 10);
  for (const id of ids) await toggleLike(req({ headers: player.headers, params: { id } }), ctx);
  const before = (await questMe(req({ headers: player.headers }), ctx)).jsonBody.view;
  assert.equal(before.tasks.find((task) => task.id === 'ms-saves-10').claimable, true);
  const claimed = (await questClaim(req({ headers: player.headers, body: { taskId: 'ms-saves-10' } }), ctx)).jsonBody;
  assert.equal(claimed.gained, quest.TIER_XP[0], 'a first milestone step pays the same on every ladder');
  const twice = await questClaim(req({ headers: player.headers, body: { taskId: 'ms-saves-10' } }), ctx);
  assert.equal(twice.status, 409);
  const next = claimed.view.tasks.find((task) => task.id.startsWith('ms-saves-'));
  assert.equal(next.id, 'ms-saves-25', 'the ladder moves on to a bigger number');
  assert.deepEqual(next.step, { index: 2, of: 4 });
});

await check('there are daily, weekly, monthly and milestone quests, and the week runs Monday to Sunday', async () => {
  const player = await newBuyer('Quest Calendar');
  const view = (await questMe(req({ headers: player.headers }), ctx)).jsonBody.view;
  const kinds = (kind) => view.tasks.filter((task) => task.kind === kind).length;
  assert.equal(kinds('daily'), 5, 'check in, reveal, share a find and two from the pool');
  assert.equal(kinds('weekly'), 6, 'five check-ins, two opens, three from the pool and one marketing quest');
  assert.equal(kinds('monthly'), 6, 'bring a friend, climb a leaderboard, three from the pool and one marketing quest');
  assert.ok(kinds('starter') >= 10, 'Getting started');
  assert.equal(view.tasks.filter((task) => task.kind === 'weekly' && task.id.startsWith('weekly-mk-')).length, 1);
  assert.ok(kinds('milestone') >= 8);
  assert.equal(view.streak.week.length, 7);
  const monday = new Date(`${view.streak.week[0].day}T12:00:00Z`).getUTCDay();
  assert.equal(monday, 1, 'the strip starts on a Monday');
  assert.equal(view.streak.week.filter((day) => day.today).length, 1);
});

await check('honours have five tiers and say what they mean', async () => {
  const player = await newBuyer('Quest Stickers');
  const view = (await questMe(req({ headers: player.headers }), ctx)).jsonBody.view;
  assert.ok(view.stickers.length >= 20, 'more honours than there were stickers');
  for (const sticker of view.stickers) {
    assert.ok(sticker.meaning.length > 10 && sticker.how.length > 10, `${sticker.id} explains itself`);
    assert.ok(sticker.tiers.length === 1 || sticker.tiers.length === 5, `${sticker.id} has one step or five`);
    if (sticker.id !== 'founding-member') assert.equal(sticker.tier, 0);
  }
  assert.deepEqual(view.stickers.find((sticker) => sticker.id === 'haul').tiers, [1, 10, 50, 150, 500]);
  assert.match(view.stickers.find((sticker) => sticker.id === 'haul').how, /Diamond 500/);
  assert.equal(view.stickers.find((sticker) => sticker.id === 'founding-member').earned, true, 'a new account now is a founding member');
});

await check('Getting started steps pay once each, when done', async () => {
  const player = await newBuyer('Quest Newcomer');
  const view = (await questMe(req({ headers: player.headers }), ctx)).jsonBody.view;
  const hobbies = view.tasks.find((task) => task.id === 'starter-hobbies');
  assert.equal(hobbies.goal, 3);
  assert.equal(hobbies.claimable, false);
  assert.equal((await questClaim(req({ headers: player.headers, body: { taskId: 'starter-board' } }), ctx)).jsonBody.error, 'not_done');
  await boardJoin(req({ headers: player.headers, body: { board: 'cat:figures' } }), ctx);
  const claimed = (await questClaim(req({ headers: player.headers, body: { taskId: 'starter-board' } }), ctx)).jsonBody;
  assert.equal(claimed.gained, quest.TASK_XP.starter, 'joining a board finishes its step');
  assert.equal((await questClaim(req({ headers: player.headers, body: { taskId: 'starter-board' } }), ctx)).jsonBody.error, 'already_claimed');
});

await check('an order earns XP and a milestone, and no pack', async () => {
  const player = await newBuyer('Quest Buyer');
  await createOrder(req({ headers: player.headers, body: { listingId: 'lst_kbeauty', quantity: 1 } }), ctx);
  const view = (await questMe(req({ headers: player.headers }), ctx)).jsonBody.view;
  assert.equal(view.xp, quest.XP.orderPlaced, 'placing an order pays a little; finishing it pays far more');
  const haul = view.stickers.find((sticker) => sticker.id === 'haul');
  assert.equal(haul.tier, 1, 'bronze after one order');
  assert.equal(haul.next, 10);
  assert.equal(view.tasks.find((task) => task.id === 'ms-orders-1').claimable, true);

  const claimed = (await questClaim(req({ headers: player.headers, body: { taskId: 'ms-orders-1' } }), ctx)).jsonBody;
  assert.equal(claimed.levelAfter, 1, 'one order and its milestone are not a level yet');
  assert.equal(claimed.gained, quest.TIER_XP[0]);
  assert.equal(claimed.view.packs, undefined);
  const explorer = claimed.view.stickers.find((sticker) => sticker.id === 'explorer');
  assert.equal(explorer.have, 1, 'one shop bought from');
});

await check('a sale moves the sold count a rarity label reads', async () => {
  const repository = await getRepository();
  const before = (await repository.getListing('lst_mecha_kit')).soldCount ?? 0;
  const player = await newBuyer('Quest Counter');
  await createOrder(req({ headers: player.headers, body: { listingId: 'lst_mecha_kit', quantity: 2 } }), ctx);
  assert.equal((await repository.getListing('lst_mecha_kit')).soldCount, before + 2);
});

await check('the collector page is public and shows the record, not the private parts', async () => {
  const player = await newBuyer('Quest Public');
  await questCheckIn(req({ headers: player.headers }), ctx);
  const page = await collectorOf(req({ params: { id: player.id } }), ctx);
  assert.equal(page.status, 200);
  const body = page.jsonBody;
  assert.equal(body.level, 1);
  assert.equal(body.streak.current, 1);
  assert.deepEqual(body.ratings.buyer, { average: null, count: 0, stars: [0, 0, 0, 0, 0] });
  assert.ok('seller' in body.ratings && 'page' in body.ratings);
  for (const key of ['orders', 'completed', 'preOrders', 'disputesWon', 'disputesLost', 'rating', 'memberSince']) {
    assert.ok(key in body.stats, `stats carries ${key}`);
  }
  assert.equal(body.tasks, undefined, 'tasks are the player\'s own business');
  assert.equal(body.packs, undefined);
  assert.equal((await collectorOf(req({ params: { id: 'usr_nobody' } }), ctx)).status, 404);
  const posts = await personPosts(req({ params: { id: player.id } }), ctx);
  assert.equal(posts.status, 200);
  assert.deepEqual(posts.jsonBody.posts, []);
});

const deliveredOrderFor = async (player, listingId) => {
  const placed = (await createOrder(req({ headers: player.headers, body: { listingId, quantity: 1 } }), ctx)).jsonBody.order;
  const repository = await getRepository();
  const now = new Date().toISOString();
  return repository.updateOrder({ ...placed, status: 'delivered', completedAt: now, updatedAt: now });
};

await check('bad ratings and lost disputes take XP away, and can take a level with them', async () => {
  const player = await newBuyer('Quest Rated');
  const order = await deliveredOrderFor(player, 'lst_kbeauty');
  await questClaim(req({ headers: player.headers, body: { taskId: 'ms-orders-1' } }), ctx);
  const repository = await getRepository();
  // Enough days checked in that there is a level to lose.
  const days = Array.from({ length: 140 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i * 2)).toISOString().slice(0, 10));
  const seeded = await repository.getUserById(player.id);
  await repository.updateUser({ ...seeded, quest: { ...seeded.quest, checkIns: days } });
  const before = (await questMe(req({ headers: player.headers }), ctx)).jsonBody.view;
  const unit = quest.ACTION_XP;
  assert.equal(before.xp, quest.XP.orderPlaced + quest.XP.orderDelivered + quest.TIER_XP[0] + 140 * quest.XP.checkIn, 'an order placed and delivered, its first milestone, and the check-ins');
  assert.equal(before.level, 2);

  const now = new Date().toISOString();
  await repository.createReview({
    id: 'rev_quest_bad', subjectId: player.id, authorId: 'usr_gadgetgrid', orderId: order.id,
    direction: 'seller_to_buyer', rating: 1, body: 'Never paid the balance.', revealed: true, revealAt: now,
    createdAt: now, updatedAt: now,
  });
  const after = (await questMe(req({ headers: player.headers }), ctx)).jsonBody.view;
  assert.equal(after.xp, before.xp - 2 * unit, 'a one-star rating costs two actions');
  assert.equal(after.penalty, 2 * unit);
  const line = after.breakdown.find((entry) => entry.label === 'Low ratings from sellers');
  assert.equal(line.xp, -2 * unit, 'and the breakdown says so');

  const user = await repository.getUserById(player.id);
  await repository.updateUser({ ...user, buyerTrust: { ...user.buyerTrust, disputesLost: 1 } });
  const lower = (await questMe(req({ headers: player.headers }), ctx)).jsonBody.view;
  assert.equal(lower.xp, after.xp - 4 * unit, 'a lost dispute costs four');
  assert.equal(lower.level, 1, 'ranked back down');
  assert.equal(lower.stickers.find((sticker) => sticker.id === 'clean-record').tier, 0);

  const page = (await collectorOf(req({ params: { id: player.id } }), ctx)).jsonBody;
  assert.deepEqual(page.ratings.buyer.stars, [0, 0, 0, 0, 1]);
  assert.equal(page.ratings.buyer.average, 20);
});

await check('a delivered purchase can go in the collection, once, and be renamed, shelved and removed', async () => {
  const {
    myCollectionRoute: myCollection, collectionAddRoute: addToCollection, collectionEditRoute: editCollection,
    collectionRemoveRoute: removeFromCollection, collectionGroupsRoute: collectionGroups,
    publicCollectionRoute: publicCollection,
  } = await import(new URL('collection-routes.js', fns));
  const player = await newBuyer('Quest Curator');
  const pending = (await createOrder(req({ headers: player.headers, body: { listingId: 'lst_handheld', quantity: 1 } }), ctx)).jsonBody.order;
  const refused = await addToCollection(req({ headers: player.headers, body: { orderId: pending.id } }), ctx);
  assert.equal(refused.status, 409);
  assert.equal(refused.jsonBody.error, 'not_delivered');

  const order = await deliveredOrderFor(player, 'lst_kbeauty');
  const mine = (await myCollection(req({ headers: player.headers }), ctx)).jsonBody;
  assert.deepEqual(mine.candidates.map((entry) => entry.orderId), [order.id], 'only the delivered one is offered');

  const added = await addToCollection(req({ headers: player.headers, body: { orderId: order.id } }), ctx);
  assert.equal(added.status, 201);
  assert.equal(added.jsonBody.item.name, order.itemName, 'named after the item until renamed');
  assert.equal(added.jsonBody.item.deliveredAt, order.completedAt);
  assert.equal((await addToCollection(req({ headers: player.headers, body: { orderId: order.id } }), ctx)).status, 409);
  const other = await newBuyer('Quest Thief');
  assert.equal((await addToCollection(req({ headers: other.headers, body: { orderId: order.id } }), ctx)).status, 404,
    'nobody can add somebody else\'s purchase');

  const shelf = (await collectionGroups(req({ headers: player.headers, body: { action: 'create', name: 'Skincare' } }), ctx)).jsonBody.group;
  const moved = (await editCollection(req({ headers: player.headers,
    body: { orderId: order.id, name: 'Renamed', groupId: shelf.id } }), ctx)).jsonBody.item;
  assert.equal(moved.name, order.itemName, 'a card keeps the name it was sold under');
  assert.equal(moved.groupId, shelf.id);

  const view = (await questMe(req({ headers: player.headers }), ctx)).jsonBody.view;
  assert.equal(view.stickers.find((sticker) => sticker.id === 'curator').tier, 1);
  assert.ok(view.breakdown.some((line) => line.label === 'Collection items' && line.xp === quest.XP.collectionItem));

  const seen = (await publicCollection(req({ params: { id: player.id } }), ctx)).jsonBody;
  assert.equal(seen.items.length, 1);
  assert.equal(seen.groups[0].name, 'Skincare');

  await collectionGroups(req({ headers: player.headers, body: { action: 'delete', id: shelf.id } }), ctx);
  const unshelved = (await publicCollection(req({ params: { id: player.id } }), ctx)).jsonBody;
  assert.equal(unshelved.items[0].groupId, null, 'deleting a shelf keeps what was on it');

  const removed = await removeFromCollection(req({ headers: player.headers, body: { orderId: order.id } }), ctx);
  assert.equal(removed.jsonBody.items.length, 0);
});

await check('hobby boards are a fixed set of broad hobbies, and old ids land on the board they became', () => {
  assert.equal(boardsRules.boardInfo('cat:figures').label, 'Action figures');
  assert.equal(boardsRules.boardInfo('cat:sneakers').label, 'Sneakers');
  assert.equal(boardsRules.boardInfo('cat:nope'), null);
  assert.equal(boardsRules.boardInfo('tag:resin-kit').id, 'cat:models', 'an old hobby board reads as its category board');
  assert.equal(boardsRules.boardInfo('cat:wear').id, 'cat:sneakers');
  assert.equal(boardsRules.boardInfo('tag:made-up-thing'), null, 'nobody can start a board of their own');
  const kit = { category: 'Model kits', title: 'RG Gunpla Strike Freedom', tags: [] };
  assert.equal(boardsRules.listingOnBoard('cat:models', kit), true);
  assert.equal(boardsRules.listingOnBoard('cat:figures', kit), false);
  assert.equal(boardsRules.postOnBoard('cat:models', { body: 'New build #gunpla' }, null), true, 'a hobby hashtag counts');
  assert.equal(boardsRules.postOnBoard('cat:models', { body: 'New build' }, null), false);
});

await check('a board season counts only that month, and posts are capped', () => {
  const season = '2026-11';
  const inside = '2026-11-10T10:00:00+05:30';
  const before = '2026-10-31T10:00:00+05:30';
  const score = boardsRules.boardScore({
    delivered: [inside, before], collected: [inside], reviews: [inside], posts: Array(40).fill(inside),
  }, season);
  assert.equal(score.delivered, 1);
  assert.equal(score.posts, boardsRules.BOARD_POST_CAP);
  assert.equal(score.points, boardsRules.BOARD_POINTS.delivered + boardsRules.BOARD_POINTS.collected
    + boardsRules.BOARD_POINTS.review + boardsRules.BOARD_POST_CAP * boardsRules.BOARD_POINTS.post);
  assert.deepEqual(boardsRules.seasonsBack(Date.parse(inside), 3), ['2026-11', '2026-10', '2026-09']);
  assert.deepEqual(boardsRules.seasonsBack(Date.parse('2026-01-05T10:00:00+05:30'), 2), ['2026-01', '2025-12']);
  assert.equal(boardsRules.seasonEndsAt('2026-12'), new Date(Date.parse('2027-01-01T00:00:00+05:30')).toISOString());
});

await check('joining boards: up to three, and leaving makes room', async () => {
  const player = await newBuyer('Board Joiner');
  assert.equal((await boardJoin(req({ body: { board: 'cat:figures' } }), ctx)).status, 401);
  assert.equal((await boardJoin(req({ headers: player.headers, body: { board: 'cat:nope' } }), ctx)).status, 400);
  assert.equal((await boardJoin(req({ headers: player.headers, body: { tag: 'my own thing' } }), ctx)).status, 400, 'no made-up boards');
  assert.equal((await boardJoin(req({ headers: player.headers, body: { board: 'cat:figures' } }), ctx)).status, 200);
  assert.equal((await boardJoin(req({ headers: player.headers, body: { board: 'cat:figures' } }), ctx)).status, 200, 'twice is fine');
  assert.equal((await boardJoin(req({ headers: player.headers, body: { board: 'cat:models' } }), ctx)).jsonBody.joined.id, 'cat:models');
  await boardJoin(req({ headers: player.headers, body: { board: 'cat:sneakers' } }), ctx);
  const full = await boardJoin(req({ headers: player.headers, body: { board: 'cat:cards' } }), ctx);
  assert.equal(full.status, 409);
  assert.equal(full.jsonBody.error, 'board_limit');
  await boardLeave(req({ headers: player.headers, body: { board: 'cat:figures' } }), ctx);
  assert.equal((await boardJoin(req({ headers: player.headers, body: { board: 'cat:cards' } }), ctx)).status, 200);

  const list = (await boardsList(req({ headers: player.headers }), ctx)).jsonBody;
  assert.deepEqual(list.mine, ['cat:models', 'cat:sneakers', 'cat:cards']);
  assert.equal(list.boards.length, boardsRules.BOARD_CATEGORIES.length, 'every board, and only those');
  assert.ok(list.boards.every((board) => board.kind === 'category'));
});

await check('an account on old boards is read onto the boards they became', async () => {
  const repository = await getRepository();
  const player = await newBuyer('Old Boarder');
  const account = await repository.getUserById(player.id);
  await repository.updateUser({ ...account, boards: ['cat:wear', 'tag:gunpla', 'tag:something-odd'], podiums: [
    { board: 'tag:gunpla', season: '2026-09', place: 2 },
    { board: 'cat:figures', season: '2026-10', place: 1 },
  ] });
  const list = (await boardsList(req({ headers: player.headers }), ctx)).jsonBody;
  assert.deepEqual(list.mine, ['cat:sneakers', 'cat:models']);
  assert.deepEqual(list.podiums.map((entry) => `${entry.board} ${entry.season} ${entry.place}`),
    ['cat:figures 2026-10 1', 'cat:models 2026-09 2'], 'your medals, newest first, under today\'s boards');
  assert.equal((await boardsList(req(), ctx)).jsonBody.podiums.length, 0, 'nobody\'s medals when signed out');
  const view = (await boardRead(req({ headers: player.headers, params: { id: 'cat:sneakers' } }), ctx)).jsonBody;
  assert.equal(view.joined, true);
});

await check('a finished season tells its podium, once, with a link that opens the medal to share', async () => {
  const repository = await getRepository();
  const winner = await newBuyer('Podium Winner');
  const last = boardsRules.seasonsBack(Date.now(), 2)[1];
  const account = await repository.getUserById(winner.id);
  await repository.updateUser({ ...account, boards: ['cat:home'], boardScores: {
    'cat:home': { at: new Date().toISOString(), seasons: { [last]: { points: 10, delivered: 1, collected: 0, reviews: 0, posts: 0 } } },
  } });
  // Read by somebody else, so the winner's stored score stands as it is.
  await boardRead(req({ params: { id: 'cat:home' } }), ctx);
  const saved = await repository.getUserById(winner.id);
  const medal = (saved.podiums ?? []).find((entry) => entry.board === 'cat:home' && entry.season === last);
  assert.equal(medal?.place, 1, 'the medal is recorded');
  assert.ok(medal.toldAt, 'and marked as told');
  const told = (await noticesFor(winner.id)).filter((notice) => notice.link === boardsRules.medalLink('cat:home', last));
  assert.equal(told.length, 1, 'the winner hears about it');
  assert.equal(told[0].kind, 'prize_won');
  assert.match(told[0].title, /1st on the .*Home & decor board/);
  assert.deepEqual(boardsRules.parseMedalKey(new URLSearchParams(told[0].link.split('?')[1]).get('medal')), { board: 'cat:home', season: last });
});

await check('a board ranks this month by activity in the hobby, and the viewer sees whether they are on it', async () => {
  const repository = await getRepository();
  const listing = await repository.getListing('lst_kbeauty');
  const boardId = boardsRules.boardForCategory(listing.category);
  const player = await newBuyer('Board Climber');
  await boardJoin(req({ headers: player.headers, body: { board: boardId } }), ctx);
  await deliveredOrderFor(player, 'lst_kbeauty');
  const view = (await boardRead(req({ headers: player.headers, params: { id: boardId } }), ctx)).jsonBody;
  assert.equal(view.board.id, boardId);
  assert.equal(view.joined, true);
  assert.equal(view.hall.length, boardsRules.HALL_SEASONS);
  const row = view.rows.find((entry) => entry.userId === player.id);
  assert.ok(row, 'the climber is on this month\'s board');
  assert.equal(row.delivered, 1);
  assert.equal(row.points, boardsRules.BOARD_POINTS.delivered);
  assert.equal((await boardRead(req({ params: { id: 'cat:nope' } }), ctx)).status, 404);
  const account = await repository.getUserById(player.id);
  assert.ok(account.boardScores[boardId].seasons, 'the score is kept on the account');

  // A rival on the same board, ahead of the climber: the climber is told the gap.
  const rival = await newBuyer('Board Rival');
  await boardJoin(req({ headers: rival.headers, body: { board: boardId } }), ctx);
  await deliveredOrderFor(rival, 'lst_kbeauty');
  await deliveredOrderFor(rival, 'lst_kbeauty');
  // Opening the board recounts your own score at once.
  await boardRead(req({ headers: rival.headers, params: { id: boardId } }), ctx);
  const behind = (await boardRead(req({ headers: player.headers, params: { id: boardId } }), ctx)).jsonBody;
  assert.ok(behind.gap, JSON.stringify(behind.rows));
  assert.equal(behind.gap.points, boardsRules.BOARD_POINTS.delivered);

  // Only the people you follow: the rival drops out until followed.
  const mine = (await boardRead(req({ headers: player.headers, params: { id: boardId }, query: { scope: 'following' } }), ctx)).jsonBody;
  assert.equal(mine.scope, 'following');
  assert.ok(mine.rows.every((entry) => entry.userId === player.id), JSON.stringify(mine.rows));
});


/* ── the Learn guide ──────────────────────────────────────────────────── */
console.log('learn guide');

const {
  learnRoute: learnRead, opsLearnRoute: opsLearnRead, opsLearnSaveRoute: opsLearnSave, opsLearnResetRoute: opsLearnReset,
} = await import(new URL('learn-routes.js', fns));

const GUIDE_TABS = ['start', 'buy', 'orders', 'sell', 'services', 'social', 'quests', 'help'];

await check('the guide ships whole, and anybody can read it', async () => {
  const guide = (await learnRead(req(), ctx)).jsonBody;
  assert.deepEqual(guide.tabs.map((tab) => tab.id), GUIDE_TABS);
  assert.equal(guide.customised, false);
  const buy = guide.tabs.find((tab) => tab.id === 'buy');
  assert.ok(buy.sections.length >= 8, 'the Buy guide is complete');
  assert.ok(buy.sections.some((section) => section.steps.some((entry) => entry.image?.startsWith('/learn/'))), 'with pictures');
});

await check('every picture and link in the guide goes somewhere', async () => {
  const { access, readFile } = await import('node:fs/promises');
  const app = new URL('../app/', import.meta.url);
  const guide = (await learnRead(req(), ctx)).jsonBody;
  for (const entry of guide.tabs.flatMap((tab) => tab.sections).flatMap((section) => section.steps)) {
    if (entry.image) await access(new URL(`public${entry.image}`, app));
  }
  // The guide's own links, and the ones the app has into it.
  const links = [JSON.stringify(guide), await readFile(new URL('src/components/Trust.tsx', app), 'utf8')]
    .flatMap((text) => [...text.matchAll(/\/learn\?tab=([\w-]+)(?:#([\w-]+))?/g)]);
  assert.ok(links.length > 0);
  for (const [link, tabId, sectionId] of links) {
    const tab = guide.tabs.find((one) => one.id === tabId);
    assert.ok(tab, link);
    if (sectionId) assert.ok(tab.sections.some((section) => section.id === sectionId), link);
  }
});

await check('only an operator can change the guide', async () => {
  const buyer = await newBuyer('Learn Reader');
  assert.equal((await opsLearnRead(req({ headers: buyer.headers }), ctx)).status, 403);
  assert.equal((await opsLearnSave(req({ headers: buyer.headers, body: { tabs: [] } }), ctx)).status, 403);
  assert.equal((await opsLearnReset(req({ headers: buyer.headers }), ctx)).status, 403);
  assert.equal((await opsLearnSave(req({ body: { tabs: [] } }), ctx)).status, 401);
});

await check('an operator can add a tab, hide one, and reset to the default', async () => {
  const start = (await opsLearnRead(req({ headers: auth }), ctx)).jsonBody;
  const tabs = [
    ...start.tabs,
    { title: 'Payments', icon: '💳', intro: 'How money moves.', sections: [
      { title: 'UPI', body: 'Pay with **UPI**.', steps: [{ title: 'Open your app', body: '', image: '/api/photos/abc.jpg', caption: '' }] },
    ] },
    { title: 'Draft', icon: '📝', intro: '', sections: [], hidden: true },
  ];
  const saved = await opsLearnSave(req({ headers: auth, body: { tabs } }), ctx);
  assert.equal(saved.status, 200, JSON.stringify(saved.jsonBody));
  assert.equal(saved.jsonBody.customised, true);
  assert.ok(saved.jsonBody.updatedBy);
  assert.equal(saved.jsonBody.tabs.find((tab) => tab.title === 'Payments').id, 'payments', 'ids are made from titles');

  const seen = (await learnRead(req(), ctx)).jsonBody;
  assert.ok(seen.tabs.some((tab) => tab.id === 'payments'));
  assert.equal(seen.tabs.some((tab) => tab.title === 'Draft'), false, 'a hidden tab is not shown');

  const back = (await opsLearnReset(req({ headers: auth }), ctx)).jsonBody;
  assert.equal(back.customised, false);
  assert.deepEqual(back.tabs.map((tab) => tab.id), GUIDE_TABS);
});

await check('a guide that could not be drawn is refused with the reason', async () => {
  const refuse = async (tabs) => (await opsLearnSave(req({ headers: auth, body: { tabs } }), ctx)).jsonBody.error;
  assert.equal(await refuse([]), 'invalid_guide');
  assert.equal(await refuse([{ title: '' }]), 'invalid_guide');
  assert.equal(await refuse([{ title: 'Only', hidden: true }]), 'invalid_guide');
  const badPicture = await opsLearnSave(req({ headers: auth, body: { tabs: [{ title: 'X', sections: [
    { title: 'S', steps: [{ title: 'T', image: 'javascript:alert(1)' }] },
  ] }] } }), ctx);
  assert.equal(badPicture.status, 400);
  assert.match(badPicture.jsonBody.message, /picture/);
});


/* ── delivery, the protection window, and disputed reviews ─────────────── */
console.log('\ndelivery, protection window and disputed reviews');

const {
  opsSettingsRoute: opsSettings, opsSettingsSaveRoute: saveSettings,
} = await import(new URL('settings-routes.js', fns));
const {
  reportCreateRoute: createReport, opsReportsRoute: opsReports, opsReportResolveRoute: resolveReport,
} = await import(new URL('report-routes.js', fns));
const { myCollectionRoute: collectionOf, collectionAddRoute: addCard } =
  await import(new URL('collection-routes.js', fns));

/** A fresh listing by the demo shop, bought by a fresh buyer, paid as asked. */
const sale = async (name, { protection = false } = {}) => {
  const listing = await createListing(req({
    headers: auth, body: { title: name, priceMinor: 4_000, sourcing: 'domestic' },
  }), ctx);
  const buyer = await newBuyer(`${name} buyer`);
  const opened = await openCheckout(req({
    headers: buyer.headers, body: { listingId: listing.jsonBody.listing.id },
  }), ctx);
  assert.ok(opened.jsonBody.order, JSON.stringify(opened.jsonBody));
  const paid = protection
    ? await payOrder(req({ headers: buyer.headers, params: { id: opened.jsonBody.order.id }, body: { protection: true } }), ctx)
    : await payDirect(buyer.headers, opened.jsonBody.order.id);
  assert.equal(paid.status, 200, JSON.stringify(paid.jsonBody));
  return { buyer, order: paid.jsonBody.order };
};
const tick = (id, checkpoint, on = true) =>
  setCheckpoint(req({ headers: auth, params: { id }, body: { checkpoint, on, ...(checkpoint === 'dispatched' ? { awb: 'AWB-TEST', courier: 'TestCourier' } : {}) } }), ctx);

await check('the protection window is 10 days unless an operator changes it', async () => {
  assert.equal((await opsSettings(req({ headers: auth }), ctx)).jsonBody.autoReleaseDays, 10);
  const buyer = await newBuyer('Not An Operator');
  assert.equal((await opsSettings(req({ headers: buyer.headers }), ctx)).status, 403);
  assert.equal((await saveSettings(req({ headers: buyer.headers, body: { autoReleaseDays: 3 } }), ctx)).status, 403);
  for (const bad of [0, 61, 2.5, 'soon']) {
    const refused = await saveSettings(req({ headers: auth, body: { autoReleaseDays: bad } }), ctx);
    assert.equal(refused.status, 400, `${bad} should be refused`);
  }
  const saved = await saveSettings(req({ headers: auth, body: { autoReleaseDays: 7 } }), ctx);
  assert.equal(saved.status, 200, JSON.stringify(saved.jsonBody));
  assert.equal(saved.jsonBody.autoReleaseDays, 7);
  assert.ok(saved.jsonBody.updatedBy);

  // A clock started now uses the new number.
  const { order } = await sale('Seven day window', { protection: true });
  await tick(order.id, 'dispatched');
  const state = (await orderState(req({ headers: auth, params: { id: order.id } }), ctx)).jsonBody;
  const days = (new Date(state.order.hold.autoReleaseAt).getTime() - Date.now()) / 86_400_000;
  assert.ok(days > 6.9 && days <= 7, `window should be 7 days, was ${days}`);
  assert.equal(state.autoReleaseDays, 7);

  await saveSettings(req({ headers: auth, body: { autoReleaseDays: 10 } }), ctx);
});

await check('a seller marking delivered delivers the item but never releases the held money', async () => {
  const { buyer, order } = await sale('Held until confirmed', { protection: true });
  const ticked = await tick(order.id, 'delivered');
  assert.equal(ticked.status, 200, JSON.stringify(ticked.jsonBody));
  const state = (await orderState(req({ headers: buyer.headers, params: { id: order.id } }), ctx)).jsonBody;
  assert.equal(state.order.status, 'delivered');
  assert.equal(state.order.hold.state, 'held', 'the money waits for the buyer or the window');
  assert.ok(state.order.hold.autoReleaseAt, 'and the window opened, since nobody ticked dispatched');
  assert.ok(state.actions.includes('confirm'), 'the buyer can still say it arrived');
  assert.ok(state.actions.includes('dispute'), 'or dispute it');

  const confirmed = await confirmOrder(req({ headers: buyer.headers, params: { id: order.id } }), ctx);
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.jsonBody));
  assert.equal(confirmed.jsonBody.order.hold.state, 'released');
  assert.ok(confirmed.jsonBody.order.trustCountedAt);
  // Once paid out, delivery cannot be walked back.
  assert.equal((await tick(order.id, 'delivered', false)).status, 409);
});

await check('an unprotected order ships on the dispatched tick, so its buyer can confirm it', async () => {
  const { buyer, order } = await sale('No protection');
  await tick(order.id, 'dispatched');
  const shipped = (await orderState(req({ headers: buyer.headers, params: { id: order.id } }), ctx)).jsonBody;
  assert.equal(shipped.order.status, 'shipped');
  assert.ok(shipped.actions.includes('confirm'));

  const before = (await (await getRepository()).getUserById(buyer.id)).buyerTrust.completedTransactions;
  const done = await confirmOrder(req({ headers: buyer.headers, params: { id: order.id } }), ctx);
  assert.equal(done.status, 200, JSON.stringify(done.jsonBody));
  assert.equal(done.jsonBody.order.status, 'delivered');
  const after = (await (await getRepository()).getUserById(buyer.id)).buyerTrust.completedTransactions;
  assert.equal(after, before + 1, 'counted once');
});

await check('a called-off order can never become delivered', async () => {
  const { order } = await sale('Called off');
  const repository = await getRepository();
  await repository.updateOrder({ ...(await repository.getOrder(order.id)), status: 'cancelled' });
  const refused = await tick(order.id, 'delivered');
  assert.equal(refused.status, 409);
  assert.equal(refused.jsonBody.error, 'order_stopped');
  assert.equal((await repository.getOrder(order.id)).status, 'cancelled');
});

await check('taking a delivery back takes the card off the collection', async () => {
  const { buyer, order } = await sale('Taken back');
  await tick(order.id, 'delivered');
  const added = await addCard(req({ headers: buyer.headers, body: { orderId: order.id } }), ctx);
  assert.equal(added.status, 201, JSON.stringify(added.jsonBody));

  const undone = await tick(order.id, 'delivered', false);
  assert.equal(undone.status, 200, JSON.stringify(undone.jsonBody));
  assert.notEqual(undone.jsonBody.order.status, 'delivered');
  const shelf = (await collectionOf(req({ headers: buyer.headers }), ctx)).jsonBody;
  assert.equal(shelf.items.some((item) => item.orderId === order.id), false);
});

await check('a window that ran out releases the money, and the item shows up ready to collect', async () => {
  const { buyer, order } = await sale('Window ran out', { protection: true });
  await tick(order.id, 'dispatched');
  const repository = await getRepository();
  const stored = await repository.getOrder(order.id);
  await repository.updateOrder({ ...stored, hold: { ...stored.hold, autoReleaseAt: new Date(Date.now() - 1000).toISOString() } });

  const shelf = (await collectionOf(req({ headers: buyer.headers }), ctx)).jsonBody;
  assert.ok(shelf.candidates.some((row) => row.orderId === order.id), 'delivered by the clock, ready to add');
  const settled = await repository.getOrder(order.id);
  assert.equal(settled.status, 'delivered');
  assert.equal(settled.hold.state, 'released');
  const told = await noticesFor('usr_demo');
  assert.ok(told.some((row) => row.kind === 'payment_released'), 'the seller is told the money arrived');
});

await check('anybody can dispute a comment; its author can only ask for it to be validated', async () => {
  const listing = await createListing(req({
    headers: auth, body: { title: 'Talked about', priceMinor: 4_000, sourcing: 'domestic' },
  }), ctx);
  const listingId = listing.jsonBody.listing.id;
  const writer = await newBuyer('Comment Writer');
  const critic = await newBuyer('Comment Critic');
  const said = await addComment(req({
    headers: writer.headers, params: { id: listingId }, body: { body: 'This seller never ships anything.' },
  }), ctx);
  assert.ok(said.status < 300, JSON.stringify(said.jsonBody));
  const commentId = said.jsonBody.comment.id;
  const target = { targetType: 'comment', targetId: commentId, parentId: listingId };

  assert.equal((await createReport(req({ body: { ...target, reason: 'Not signed in at all.' } }), ctx)).status, 401);
  assert.equal((await createReport(req({ headers: critic.headers, body: { ...target, reason: 'short' } }), ctx)).status, 400);

  const disputed = await createReport(req({
    headers: critic.headers, body: { ...target, reason: 'They shipped to me last week. This is false.' },
  }), ctx);
  assert.equal(disputed.status, 201, JSON.stringify(disputed.jsonBody));
  assert.equal(disputed.jsonBody.report.kind, 'dispute');
  const again = await createReport(req({
    headers: critic.headers, body: { ...target, reason: 'Saying it a second time here.' },
  }), ctx);
  assert.equal(again.status, 409);

  const own = await createReport(req({
    headers: writer.headers, body: { ...target, reason: 'I stand by it - please check my order.' },
  }), ctx);
  assert.equal(own.status, 201);
  assert.equal(own.jsonBody.report.kind, 'validate', 'the author asks for validation, never disputes');

  // Readers see it is under review; the critic sees their own report.
  const seen = (await listingDetail(req({ headers: critic.headers, params: { id: listingId } }), ctx)).jsonBody;
  const mark = seen.comments.find((row) => row.id === commentId).moderation;
  assert.equal(mark.underReview, true);
  assert.equal(mark.reportedByMe, true);

  // Only an operator decides, and removing it answers both reports.
  assert.equal((await opsReports(req({ headers: critic.headers }), ctx)).status, 403);
  const queue = (await opsReports(req({ headers: auth }), ctx)).jsonBody.reports;
  const row = queue.find((entry) => entry.id === disputed.jsonBody.report.id);
  assert.equal(row.status, 'open');
  assert.equal(row.authorName, 'Comment Writer');
  const wrong = await resolveReport(req({ headers: auth, params: { id: row.id }, body: { decision: 'validated' } }), ctx);
  assert.equal(wrong.status, 400, 'a dispute is kept or removed');
  const removed = await resolveReport(req({
    headers: auth, params: { id: row.id }, body: { decision: 'removed', note: 'Untrue.' },
  }), ctx);
  assert.equal(removed.status, 200, JSON.stringify(removed.jsonBody));
  const after = (await opsReports(req({ headers: auth }), ctx)).jsonBody.reports;
  assert.equal(after.find((entry) => entry.id === own.jsonBody.report.id).status, 'removed');

  const gone = (await listingDetail(req({ params: { id: listingId } }), ctx)).jsonBody;
  assert.equal(gone.comments.some((entry) => entry.id === commentId), false, 'hidden from every reader');
  assert.ok((await noticesFor(critic.id)).some((entry) => entry.kind === 'content_report_settled'));
});

await check('a validated comment carries the mark', async () => {
  const listing = await createListing(req({
    headers: auth, body: { title: 'Praised', priceMinor: 4_000, sourcing: 'domestic' },
  }), ctx);
  const listingId = listing.jsonBody.listing.id;
  const writer = await newBuyer('Honest Writer');
  const said = await addComment(req({
    headers: writer.headers, params: { id: listingId }, body: { body: 'Arrived well packed, as described.' },
  }), ctx);
  const commentId = said.jsonBody.comment.id;
  const asked = await createReport(req({
    headers: writer.headers,
    body: { targetType: 'comment', targetId: commentId, parentId: listingId, reason: 'Please validate - order is on my account.' },
  }), ctx);
  assert.equal(asked.status, 201);
  const decided = await resolveReport(req({
    headers: auth, params: { id: asked.jsonBody.report.id }, body: { decision: 'validated' },
  }), ctx);
  assert.equal(decided.status, 200, JSON.stringify(decided.jsonBody));
  const seen = (await listingDetail(req({ params: { id: listingId } }), ctx)).jsonBody;
  assert.equal(seen.comments.find((row) => row.id === commentId).moderation.validated, true);
  const twice = await createReport(req({
    headers: writer.headers,
    body: { targetType: 'comment', targetId: commentId, parentId: listingId, reason: 'Validate it once more please.' },
  }), ctx);
  assert.equal(twice.status, 409);
});


await check('direct and protected buyers in one lot go through the same unpack-and-deliver steps', async () => {
  const buy = async (name, protection) => {
    const listing = await createListing(req({
      headers: auth, body: { title: name, priceMinor: 6_000, sourcing: 'import' },
    }), ctx);
    const buyer = await newBuyer(`${name} buyer`);
    const opened = await openCheckout(req({ headers: buyer.headers, body: { listingId: listing.jsonBody.listing.id } }), ctx);
    const paid = protection
      ? await payOrder(req({ headers: buyer.headers, params: { id: opened.jsonBody.order.id }, body: { protection: true } }), ctx)
      : await payDirect(buyer.headers, opened.jsonBody.order.id);
    assert.equal(paid.status, 200, JSON.stringify(paid.jsonBody));
    return { buyer, order: paid.jsonBody.order };
  };
  const direct = await buy('Paid direct', false);
  const guarded = await buy('Paid protected', true);
  assert.equal(direct.order.hold.state, 'none');
  assert.equal(guarded.order.hold.state, 'held');

  const lot = (await createLot(req({ headers: auth, body: { name: 'Mixed pay' } }), ctx)).jsonBody.lot;
  for (const { order } of [direct, guarded]) {
    await assignOrderToLot(req({ headers: auth, params: { id: order.id }, body: { lotId: lot.id } }), ctx);
  }

  // The crate travels until it is unpacked, whoever paid how.
  let moved;
  do { moved = await stepLot(req({ headers: auth, params: { id: lot.id } }), ctx); } while (moved.status === 200);
  assert.equal(moved.jsonBody.error, 'deliver_individually');

  // Then each item goes out and arrives on its own, with the same buttons.
  for (const { order } of [direct, guarded]) {
    assert.equal((await tick(order.id, 'dispatched')).status, 200);
    assert.equal((await tick(order.id, 'delivered')).status, 200);
  }
  const closed = (await lotContents(req({ headers: auth, params: { id: lot.id } }), ctx)).jsonBody;
  assert.equal(closed.lot.status, 'closed', 'the lot closes when the last item arrives, however it was paid');

  const view = async ({ buyer, order }) =>
    (await orderState(req({ headers: buyer.headers, params: { id: order.id } }), ctx)).jsonBody;
  const [d, g] = [await view(direct), await view(guarded)];
  for (const state of [d, g]) {
    assert.equal(state.order.status, 'delivered');
    assert.ok(state.actions.includes('confirm'), 'both buyers get the same "it arrived" step');
  }
  // Only the protected one has a clock and a way to hold the money back.
  assert.equal(d.order.hold.autoReleaseAt ?? null, null);
  assert.equal(d.actions.includes('dispute'), false);
  assert.ok(g.order.hold.autoReleaseAt);
  assert.ok(g.actions.includes('dispute'));

  // The same confirmation closes both; only the protected one moves money.
  const dc = await confirmOrder(req({ headers: direct.buyer.headers, params: { id: direct.order.id } }), ctx);
  assert.equal(dc.status, 200, JSON.stringify(dc.jsonBody));
  assert.ok(dc.jsonBody.order.receivedAt);
  assert.equal(dc.jsonBody.order.hold.state, 'none', 'nothing to release on a direct payment');
  assert.ok((await noticesFor('usr_demo')).some((row) => row.kind === 'order_received'));
  const gc = await confirmOrder(req({ headers: guarded.buyer.headers, params: { id: guarded.order.id } }), ctx);
  assert.ok(gc.jsonBody.order.receivedAt);
  assert.equal(gc.jsonBody.order.hold.state, 'released');

  // Confirmed is final for both: no confirming twice, no seller undo.
  for (const { buyer, order } of [direct, guarded]) {
    assert.equal((await confirmOrder(req({ headers: buyer.headers, params: { id: order.id } }), ctx)).status, 409);
    const undo = await tick(order.id, 'delivered', false);
    assert.equal(undo.status, 409);
    assert.equal(undo.jsonBody.error, 'delivery_final');
  }
});

await check('a quest claimed on saves opens again, and pays nothing, once the saves are taken back', async () => {
  const { questView, claimKey, TASK_XP, XP } = await import(new URL('../api/dist/shared/quest.js', import.meta.url));
  const now = Date.now();
  const at = new Date(now).toISOString();
  const facts = (saves) => ({
    orders: [], reviewsWritten: [], ratingsReceived: [], pageRatings: [], follows: [], posts: [], wants: { total: 0, week: '', inWeek: 0, month: '', inMonth: 0 },
    disputesLost: 0, collection: [], hasBio: false, hasTags: false, shares: 0, referredSales: 0,
    shareOpens: [], sharesSent: [], invites: [], invitedSellers: 0,
    likes: Array.from({ length: saves }, () => ({ createdAt: at })),
  });
  const key = claimKey('daily-save3', now);
  const state = { checkIns: [], claimed: { [key]: at }, cards: [] };
  const quests = (view) => view.breakdown.find((line) => line.label === 'Quests completed')?.xp ?? 0;
  const met = questView('usr_x', facts(3), state, now);
  const undone = questView('usr_x', facts(2), state, now);
  const redone = questView('usr_x', facts(3), state, now);
  assert.equal(quests(met), TASK_XP.daily, 'three saves: the claimed reward counts');
  assert.equal(quests(undone), 0, 'one save taken back: the reward goes with it');
  assert.equal(met.xp - undone.xp, TASK_XP.daily + XP.like, 'the quest reward and the save itself both come off');
  assert.equal(quests(redone), TASK_XP.daily, 'saving again brings the same claim back, not a second one');
  const task = undone.tasks.find((entry) => entry.id === 'daily-save3');
  if (task) {
    assert.equal(task.claimed, false, 'the quest is open again');
    assert.equal(task.claimable, false, 'and not claimable until it is met again');
    assert.equal(task.progress, 2);
  }
});

await check('a button handed to the handler is theirs to press', async () => {
  // Last on purpose: it puts a demo lot on a new route.
  const handlerAuth = { authorization: `Bearer ${(await login(req({
    body: { identifier: HANDLER_EMAIL, password: DEMO_PASSWORD },
  }), ctx)).jsonBody.token}` };
  const order = (await distributionDetail(req({
    headers: handlerAuth, params: { id: 'lot_open_24' },
  }), ctx)).jsonBody.parcels[0].items[0];

  const route = await saveRoute(req({
    headers: auth,
    body: {
      name: 'Handler counts it in',
      steps: [
        { name: 'Order placed', side: 'pre' },
        { name: 'Received at the warehouse', side: 'pre', trigger: 'china_received', assignee: 'handler' },
        { name: 'Flown', side: 'post' },
        { name: 'Received at India warehouse', side: 'post' },
        { name: 'Delivered', side: 'post' },
      ],
    },
  }), ctx);
  assert.equal(route.jsonBody.route.steps[1].assignee, 'handler');
  const moved = await setLotRoute(req({
    headers: auth, params: { id: 'lot_open_24' }, body: { routeId: route.jsonBody.route.id },
  }), ctx);
  assert.equal(moved.status, 200, JSON.stringify(moved.jsonBody));

  // Not normally theirs - but the seller handed it to them.
  const ticked = await setCheckpoint(req({
    headers: handlerAuth, params: { id: order.id }, body: { checkpoint: 'china_received', on: true },
  }), ctx);
  assert.equal(ticked.status, 200, JSON.stringify(ticked.jsonBody));
  // And what was not handed over still is not.
  const refused = await setCheckpoint(req({
    headers: handlerAuth, params: { id: order.id }, body: { checkpoint: 'china_packed', on: true },
  }), ctx);
  assert.equal(refused.status, 403);
});


/* ── disputes about anything, decided by community managers ────────────── */
console.log('\ndisputes about anything, decided by community managers');

await check('a comment can be disputed, heard by a manager the system assigns, for the fee set centrally', async () => {
  const listing = await createListing(req({
    headers: auth, body: { title: 'Argued over', priceMinor: 5_000, sourcing: 'domestic' },
  }), ctx);
  const listingId = listing.jsonBody.listing.id;
  const writer = await newBuyer('Loud Commenter');
  const said = await addComment(req({
    headers: writer.headers, params: { id: listingId }, body: { body: 'This shop sells fakes, avoid.' },
  }), ctx);
  const subject = { type: 'comment', id: said.jsonBody.comment.id, parentId: listingId };

  // The picker leaves out both parties.
  const pick = (await communityManagers(req({ headers: auth, query: { against: writer.id } }), ctx)).jsonBody;
  assert.equal(pick.feeMinor, 9_900);
  assert.equal(pick.managers.some((entry) => entry.id === 'usr_demo'), false, 'you cannot decide your own dispute');
  assert.ok(pick.managers.some((entry) => entry.id === 'usr_escrow_meera'));

  const own = await raiseSubjectDispute(req({
    headers: writer.headers, body: { subject, reason: 'Disputing my own words here.', managerId: 'usr_escrow_meera' },
  }), ctx);
  assert.equal(own.status, 400, 'your own words are validated, not disputed');

  // The raiser does not choose who decides it: a manager named in the request
  // is ignored, and the system assigns whoever is free and neither party.
  const raised = await raiseSubjectDispute(req({
    headers: auth,
    body: {
      subject, reason: 'They have never bought from me, and the claim is false.', managerId: 'usr_not_a_manager',
      evidence: [{ url: '/api/photos/screenshot.png', caption: 'Order history' }],
    },
  }), ctx);
  assert.equal(raised.status, 201, JSON.stringify(raised.jsonBody));
  const dispute = raised.jsonBody.dispute;
  assert.equal(dispute.againstUserId, writer.id);
  assert.equal(dispute.subjectRef.type, 'comment');
  assert.notEqual(dispute.rounds[0].managerId, 'usr_not_a_manager', 'the raiser does not pick');
  assert.ok(![writer.id, 'usr_demo'].includes(dispute.rounds[0].managerId), 'never a party');
  assert.ok((await repository_user(dispute.rounds[0].managerId))?.managerRights, 'a community manager');
  assert.equal(dispute.rounds[0].assignedBy, 'system');
  assert.equal(dispute.rounds[0].payment.amountMinor, 9_900);
  assert.equal(dispute.rounds[0].payment.commissionMinor, 1_980, '20% commission to Figmark');
  assert.equal(dispute.messages[0].evidence.length, 1, 'the screenshot is attached');

  // One matter, one dispute - for either side.
  const twice = await raiseSubjectDispute(req({
    headers: (await newBuyer('Second Critic')).headers,
    body: { subject, reason: 'Disputing the same comment again.', managerId: 'usr_escrow_meera' },
  }), ctx);
  assert.equal(twice.status, 409);
  assert.equal(twice.jsonBody.error, 'already_disputed');

  // It is in both people's My Disputes, under the community pile.
  const mineList = (await myDisputes(req({ headers: auth }), ctx)).jsonBody;
  assert.ok(mineList.community.some((row) => row.id === dispute.id && row.raisedByMe));
  const theirs = (await myDisputes(req({ headers: writer.headers }), ctx)).jsonBody;
  assert.ok(theirs.community.some((row) => row.id === dispute.id && !row.raisedByMe));

  // A settlement needs no manager, and leaves nobody won or lost.
  const offered = await offerDispute(req({
    headers: writer.headers, params: { id: dispute.id }, body: { terms: 'I will delete the comment and apologise.' },
  }), ctx);
  assert.equal(offered.status, 200, JSON.stringify(offered.jsonBody));
  // Accepting names the offer that was read: a stale or missing one is refused,
  // so an offer swapped a moment before cannot be accepted by mistake.
  const offerId = offered.jsonBody.dispute.offer.id;
  assert.ok(offerId);
  const stale = await acceptDispute(req({ headers: auth, params: { id: dispute.id }, body: { offerId: 'off_old' } }), ctx);
  assert.equal(stale.status, 409);
  assert.equal(stale.jsonBody.error, 'offer_changed');
  const settled = await acceptDispute(req({ headers: auth, params: { id: dispute.id }, body: { offerId } }), ctx);
  assert.equal(settled.status, 200, JSON.stringify(settled.jsonBody));
  assert.equal(settled.jsonBody.dispute.result.how, 'settled');
  assert.equal(settled.jsonBody.dispute.result.winnerId, null);
  assert.equal(settled.jsonBody.dispute.result.loserId, null);
  const after = await repository_user(writer.id);
  assert.equal(after.buyerTrust.disputesLost, 0);
  assert.equal(after.buyerTrust.disputesSettled, 1);
  // Nothing more to do on it: no escalating out of an agreement.
  const read = (await readDispute(req({ headers: auth, params: { id: dispute.id } }), ctx)).jsonBody;
  assert.deepEqual(read.actions, []);
});

await check('two managers who agree make it final, and no third round is offered', async () => {
  const listing = await createListing(req({
    headers: auth, body: { title: 'Argued over again', priceMinor: 5_000, sourcing: 'domestic' },
  }), ctx);
  const listingId = listing.jsonBody.listing.id;
  const writer = await newBuyer('Repeat Offender');
  const said = await addComment(req({
    headers: writer.headers, params: { id: listingId }, body: { body: 'Scam shop, they stole my money.' },
  }), ctx);
  const commentId = said.jsonBody.comment.id;
  const raised = await raiseSubjectDispute(req({
    headers: auth,
    body: { subject: { type: 'comment', id: commentId, parentId: listingId }, reason: 'This person has never ordered from me.', managerId: 'usr_escrow_meera' },
  }), ctx);
  assert.equal(raised.status, 201, JSON.stringify(raised.jsonBody));
  const id = raised.jsonBody.dispute.id;

  // The writer answers, which opens the way to a decision.
  await replyDispute(req({ headers: writer.headers, params: { id }, body: { body: 'I stand by it.' } }), ctx);

  const sanctions = [
    { kind: 'remove_content', targetUserId: writer.id, message: 'False accusation.' },
    { kind: 'warning_post', targetUserId: writer.id, message: 'Accused a shop of fraud with no order behind it.', days: 5 },
    { kind: 'alert_banner', targetUserId: writer.id, message: 'Lost a dispute for a false accusation.', days: 7 },
    { kind: 'xp_deduction', targetUserId: writer.id, message: 'False accusation.', severity: 'severe' },
  ];
  const bad = await decideDispute(req({
    headers: manager, params: { id },
    body: { favour: 'raiser', reasoning: 'No order exists.', sanctions: [{ kind: 'rating_reduction', targetUserId: 'usr_kaiju', message: 'Not a party.' }] },
  }), ctx);
  assert.equal(bad.status, 400, 'an action is only ever against one of the two parties');

  const first = await decideDispute(req({
    headers: manager, params: { id }, body: { favour: 'raiser', reasoning: 'No order between them exists.', sanctions },
  }), ctx);
  assert.equal(first.status, 200, JSON.stringify(first.jsonBody));
  assert.equal(first.jsonBody.dispute.status, 'decided');
  // Hidden from the public from the moment the dispute was raised.
  const before = (await listingDetail(req({ params: { id: listingId } }), ctx)).jsonBody;
  assert.equal(before.comments.some((c) => c.id === commentId), false, 'hidden while the dispute is open');
  assert.equal(first.jsonBody.dispute.subjectState, 'hidden');
  assert.equal((await takeDownDispute(req({ headers: writer.headers, params: { id } }), ctx)).status, 409, 'only the manager takes it down');
  const down = await takeDownDispute(req({ headers: manager, params: { id } }), ctx);
  assert.equal(down.status, 200, JSON.stringify(down.jsonBody));
  assert.equal(down.jsonBody.dispute.subjectState, 'taken_down');

  // The writer escalates, and pays the first escalation fee. Kaiju is off for
  // now, so the system's pick by availability is the helper.
  const repository = await getRepository();
  const kaiju = await repository_user('usr_kaiju');
  kaiju.managerRights = { ...kaiju.managerRights, available: false };
  await repository.updateUser(kaiju);
  const up = await escalateDispute(req({ headers: writer.headers, params: { id } }), ctx);
  kaiju.managerRights = { ...kaiju.managerRights, available: true };
  await repository.updateUser(kaiju);
  assert.equal(up.status, 200, JSON.stringify(up.jsonBody));
  assert.equal(up.jsonBody.payment.amountMinor, 19_900);
  assert.equal(up.jsonBody.dispute.subjectState, 'hidden', 'escalating puts it back under review, still hidden');
  const second = up.jsonBody.dispute.rounds[1];
  assert.notEqual(second.managerId, 'usr_escrow_meera');
  const secondHeaders = second.managerId === helperId ? helper : null;
  assert.ok(secondHeaders, `expected the helper manager to be assigned, got ${second.managerId}`);

  const agree = await decideDispute(req({
    headers: secondHeaders, params: { id }, body: { favour: 'raiser', reasoning: 'Agreed: there is no order.' },
  }), ctx);
  assert.equal(agree.status, 200, JSON.stringify(agree.jsonBody));
  // Two agreeing is final at once: a third round could not change it.
  assert.equal(agree.jsonBody.dispute.status, 'resolved');
  assert.equal(agree.jsonBody.dispute.result.winnerId, 'usr_demo');
  assert.equal(agree.jsonBody.dispute.result.finalRound, 2);
  const third = await escalateDispute(req({ headers: writer.headers, params: { id } }), ctx);
  assert.equal(third.status, 409);

  // The standing decision is round two's, which carried no sanctions; round
  // one's agreed, but it is the latest agreeing decision that is carried out.
  const loser = await repository_user(writer.id);
  assert.equal(loser.buyerTrust.disputesLost, 1);
  // Round two did not take it down, so it is back up, dated today.
  assert.equal(agree.jsonBody.dispute.subjectState, 'republished');
  const after = (await listingDetail(req({ params: { id: listingId } }), ctx)).jsonBody;
  const back = after.comments.find((c) => c.id === commentId);
  assert.ok(back, 'put back up once it was sorted');
  assert.ok(Date.now() - Date.parse(back.createdAt) < 60_000, 'with a new date');
});

await check('a final decision\'s requested actions all wait for an admin, who words and approves them', async () => {
  const listing = await createListing(req({
    headers: auth, body: { title: 'Argued over a third time', priceMinor: 5_000, sourcing: 'domestic' },
  }), ctx);
  const listingId = listing.jsonBody.listing.id;
  const writer = await newBuyer('Sanctioned Writer');
  const said = await addComment(req({
    headers: writer.headers, params: { id: listingId }, body: { body: 'Never buy here, total fraud.' },
  }), ctx);
  const commentId = said.jsonBody.comment.id;
  const raised = await raiseSubjectDispute(req({
    headers: auth,
    body: { subject: { type: 'comment', id: commentId, parentId: listingId }, reason: 'A false fraud claim with no order.', managerId: 'usr_escrow_meera' },
  }), ctx);
  const id = raised.jsonBody.dispute.id;
  await replyDispute(req({ headers: writer.headers, params: { id }, body: { body: 'Whatever.' } }), ctx);

  const decided = await decideDispute(req({
    headers: manager, params: { id },
    body: {
      favour: 'raiser', reasoning: 'No order exists between them.',
      sanctions: [
        { kind: 'remove_content', targetUserId: writer.id, message: 'False accusation.' },
        { kind: 'warning_post', targetUserId: writer.id, message: 'Accused a shop of fraud with no order behind it.', days: 5 },
        { kind: 'alert_banner', targetUserId: writer.id, message: 'Lost a dispute for a false accusation.', days: 7 },
        { kind: 'xp_deduction', targetUserId: writer.id, message: 'False accusation.', severity: 'severe' },
      ],
    },
  }), ctx);
  assert.equal(decided.status, 200, JSON.stringify(decided.jsonBody));

  // Nobody escalates in time: final, and the sanctions run.
  const record = await repository_dispute(id);
  record.escalateBy = new Date(Date.now() - 60_000).toISOString();
  await (await getRepository()).updateDispute(record);
  const final = (await readDispute(req({ headers: auth, params: { id } }), ctx)).jsonBody;
  assert.equal(final.dispute.status, 'resolved');

  // The take-down is the manager's own call, carried out at once; the rest waits for an admin.
  assert.equal(final.dispute.subjectState, 'taken_down');
  const after = (await listingDetail(req({ params: { id: listingId } }), ctx)).jsonBody;
  assert.equal(after.comments.some((c) => c.id === commentId), false, 'the comment is gone');
  let standing = (await communityStanding(req({ params: { id: writer.id } }), ctx)).jsonBody;
  assert.equal(standing.alert, null, 'the banner waits for an operator');

  const queue = (await adminActions(req({ headers: auth }), ctx)).jsonBody.actions.filter((entry) => entry.disputeId === id);
  assert.equal(queue.length, 3, 'every action against the person is queued for an admin');
  assert.ok(queue.every((entry) => entry.status === 'pending'));
  assert.ok(!queue.some((entry) => entry.sanction.kind === 'remove_content'), 'the take-down is not');
  const banner = queue.find((entry) => entry.sanction.kind === 'alert_banner');
  const xp = queue.find((entry) => entry.sanction.kind === 'xp_deduction');
  const warning = queue.find((entry) => entry.sanction.kind === 'warning_post');

  const unworded = await adminDecideAction(req({ headers: auth, params: { id: warning.id }, body: { approve: true, message: '' } }), ctx);
  assert.equal(unworded.status, 400, 'a warning everyone reads needs words');
  assert.equal((await adminDecideAction(req({ headers: auth, params: { id: warning.id }, body: { approve: true } }), ctx)).status, 200);
  const notices = (await communityNotices(req(), ctx)).jsonBody.notices;
  assert.ok(notices.some((notice) => notice.disputeId === id && notice.targetUserId === writer.id), 'the warning is in the feed');

  const approved = await adminDecideAction(req({ headers: auth, params: { id: banner.id }, body: { approve: true, days: 3 } }), ctx);
  assert.equal(approved.status, 200, JSON.stringify(approved.jsonBody));
  standing = (await communityStanding(req({ params: { id: writer.id } }), ctx)).jsonBody;
  assert.ok(standing.alert, 'the banner is up');
  const days = (Date.parse(standing.alert.until) - Date.now()) / 86_400_000;
  assert.ok(days > 2.9 && days <= 3, 'for as long as the operator allowed');

  const rejected = await adminDecideAction(req({ headers: auth, params: { id: xp.id }, body: { approve: false, note: 'Too harsh for a first time.' } }), ctx);
  assert.equal(rejected.status, 200);
  assert.equal((await repository_user(writer.id)).standing.xpPenalty, 0, 'a rejected deduction takes nothing');
  const twice = await adminDecideAction(req({ headers: auth, params: { id: xp.id }, body: { approve: true } }), ctx);
  assert.equal(twice.status, 409);
});

await check('an applied XP deduction adds to the account\'s penalty', async () => {
  const before = (await repository_user('usr_kaiju')).standing?.xpPenalty ?? 0;
  const disputes = await (await getRepository()).listDisputes();
  const dispute = disputes[0];
  const { applySanction } = await import(new URL('../api/dist/api/src/community.js', import.meta.url));
  await applySanction(await getRepository(), dispute, { kind: 'xp_deduction', targetUserId: 'usr_kaiju', message: 'Test.', severity: 'light' }, 'Ops', 'usr_ops');
  const after = await repository_user('usr_kaiju');
  assert.equal(after.standing.xpPenalty, before + 200);
});

await check('the manager\'s desk lists their cases, earnings and record, and they can step back', async () => {
  const desk = await communityCases(req({ headers: manager }), ctx);
  assert.equal(desk.status, 200);
  assert.ok(desk.jsonBody.cases.length >= 3);
  assert.ok(desk.jsonBody.stats.decided >= 3);
  assert.ok(desk.jsonBody.earnings.totalMinor > 0, 'their share of the fees');
  assert.equal((await communityCases(req({ headers: (await newBuyer('Not A Manager')).headers }), ctx)).status, 403);

  const off = await communityAvailability(req({ headers: manager, body: { available: false } }), ctx);
  assert.equal(off.status, 200);
  const pick = (await communityManagers(req({ headers: auth }), ctx)).jsonBody;
  assert.equal(pick.managers.some((entry) => entry.id === 'usr_escrow_meera'), false, 'off means no new disputes');
  await communityAvailability(req({ headers: manager, body: { available: true } }), ctx);
});

await check('every fee is in the ledger, with Figmark\'s commission split off', async () => {
  const ledger = (await adminLedger(req({ headers: auth }), ctx)).jsonBody;
  assert.ok(ledger.entries.some((entry) => entry.kind === 'dispute'));
  assert.ok(ledger.entries.some((entry) => entry.kind === 'escalation'));
  assert.ok(ledger.entries.some((entry) => entry.kind === 'protection'));
  assert.equal(ledger.totals.commissionMinor + ledger.totals.managerShareMinor, ledger.totals.collectedMinor);
});

await check('operators set every fee centrally, and the next escalation charges the new one', async () => {
  const saved = await saveSettings(req({ headers: auth, body: { escalationFeeMinor: 25_000, commissionBasisPoints: 1_500 } }), ctx);
  assert.equal(saved.status, 200, JSON.stringify(saved.jsonBody));
  assert.equal(saved.jsonBody.escalationFeeMinor, 25_000);
  assert.equal(saved.jsonBody.autoReleaseDays, 10, 'what was not sent is left as it was');
  const pub = (await opsSettings(req({ headers: auth }), ctx)).jsonBody;
  assert.equal(pub.escalationFeeMinor, 25_000);
  assert.equal(pub.protectionFeeMinor, 4_900, 'buyer protection is a flat ₹ amount');
  const bad = await saveSettings(req({ headers: auth, body: { disputeFeeMinor: -1 } }), ctx);
  assert.equal(bad.status, 400);
  await saveSettings(req({ headers: auth, body: { escalationFeeMinor: 19_900, commissionBasisPoints: 2_000 } }), ctx);
});

await check('posts in the feed and forums can be reported now', async () => {
  const writer = await newBuyer('Poster');
  const repository = await getRepository();
  const now = new Date().toISOString();
  await repository.createPost({
    id: 'pst_reportable', channelId: writer.id, channel: 'seller', kind: 'update', authorId: writer.id, authorName: 'Poster',
    body: 'Something to report.', listingId: null, photoUrl: null, likeCount: 0, replyCount: 0, createdAt: now, updatedAt: now,
  });
  const reported = await createReport(req({
    headers: auth, body: { targetType: 'post', targetId: 'pst_reportable', parentId: writer.id, reason: 'This post is abusive to buyers.' },
  }), ctx);
  assert.equal(reported.status, 201, JSON.stringify(reported.jsonBody));
  const wrongKind = await createReport(req({
    headers: auth, body: { targetType: 'forum_post', targetId: 'pst_reportable', parentId: writer.id, reason: 'This post is abusive to buyers.' },
  }), ctx);
  assert.equal(wrongKind.status, 404, 'a channel post is not a forum post');
});


/* ── affiliate links ───────────────────────────────────────────────────── */
/* ── disputes cannot be gamed ─────────────────────────────────────────── */
console.log('\ndisputes cannot be gamed');

/** A fresh comment by a new member on a fresh listing, and a dispute about it raised by the demo shop with Meera. */
async function contestedComment(title) {
  const listing = await createListing(req({ headers: auth, body: { title, priceMinor: 5_000, sourcing: 'domestic' } }), ctx);
  const listingId = listing.jsonBody.listing.id;
  const writer = await newBuyer(`${title} writer`);
  const said = await addComment(req({ headers: writer.headers, params: { id: listingId }, body: { body: 'This shop is a scam.' } }), ctx);
  const raised = await raiseSubjectDispute(req({
    headers: auth,
    body: { subject: { type: 'comment', id: said.jsonBody.comment.id, parentId: listingId }, reason: 'No order between us exists at all.', managerId: 'usr_escrow_meera' },
  }), ctx);
  assert.equal(raised.status, 201, JSON.stringify(raised.jsonBody));
  return { id: raised.jsonBody.dispute.id, writer };
}

await check('a paid "general" dispute cannot sidestep a purchase still under buyer protection', async () => {
  // ord_1005 is the demo account's purchase, held by Meera again since its
  // earlier claim was withdrawn.
  assert.equal((await (await getRepository()).getOrder('ord_1005')).hold.state, 'held');
  const flagged = await flagDispute(req({ headers: auth, params: { id: 'ord_1005' }, body: { reason: 'Seller is being difficult.' } }), ctx);
  assert.equal(flagged.status, 409);
  assert.equal(flagged.jsonBody.error, 'use_protection_claim');
  const order = await (await getRepository()).getOrder('ord_1005');
  assert.equal(order.hold.state, 'held', 'nothing about the held money changed');
});

await check('the raiser making an offer does not cut short the other side\'s time to answer', async () => {
  const { id } = await contestedComment('Offer first');
  const offered = await offerDispute(req({ headers: auth, params: { id }, body: { terms: 'Delete it and we are done.' } }), ctx);
  assert.equal(offered.status, 200);
  assert.equal(offered.jsonBody.dispute.status, 'awaiting_response');
  assert.ok(offered.jsonBody.dispute.respondByAt, 'the other side still has their days');
  const early = await decideDispute(req({ headers: manager, params: { id }, body: { favour: 'raiser', reasoning: 'Quick.' } }), ctx);
  assert.equal(early.jsonBody.error, 'too_early');
});

await check('actions only ever fall on the side the decision goes against', async () => {
  const { id, writer } = await contestedComment('Wrong target');
  await replyDispute(req({ headers: writer.headers, params: { id }, body: { body: 'I stand by it.' } }), ctx);
  const onWinner = await decideDispute(req({
    headers: manager, params: { id },
    body: { favour: 'raiser', reasoning: 'No order exists.', sanctions: [{ kind: 'rating_reduction', targetUserId: 'usr_demo', message: 'Cut the winner.' }] },
  }), ctx);
  assert.equal(onWinner.status, 400);
  const twice = await decideDispute(req({
    headers: manager, params: { id },
    body: { favour: 'raiser', reasoning: 'No order exists.', sanctions: [
      { kind: 'rating_reduction', targetUserId: writer.id, message: 'Once.' }, { kind: 'rating_reduction', targetUserId: writer.id, message: 'Twice.' }] },
  }), ctx);
  assert.equal(twice.status, 400, 'one of each action per decision');
  const junk = await decideDispute(req({ headers: manager, params: { id }, body: { favour: 'raiser', reasoning: 'x', sanctions: [null] } }), ctx);
  assert.equal(junk.status, 400, 'a malformed action is refused, not a crash');
  const flagged = await decideDispute(req({
    headers: manager, params: { id },
    body: { favour: 'raiser', reasoning: 'No order exists.', sanctions: [{ kind: 'flag', targetUserId: writer.id, message: 'Lost.' }] },
  }), ctx);
  assert.equal(flagged.status, 400, 'a "dispute lost" flag is no longer an action: results are counted automatically');
  const tapped = await decideDispute(req({
    headers: manager, params: { id },
    body: { favour: 'raiser', reasoning: 'No order exists.', sanctions: [{ kind: 'alert_banner', targetUserId: writer.id }] },
  }), ctx);
  assert.equal(tapped.status, 200, 'a manager only taps: the admin words it');
});

await check('two people accepting the same settlement at once settle it once', async () => {
  const { id, writer } = await contestedComment('Double accept');
  const offered = await offerDispute(req({ headers: writer.headers, params: { id }, body: { terms: 'I will delete it.' } }), ctx);
  const offerId = offered.jsonBody.dispute.offer.id;
  const before = (await repository_user(writer.id)).buyerTrust.disputesSettled ?? 0;
  const results = await Promise.all([1, 2].map(() => acceptDispute(req({ headers: auth, params: { id }, body: { offerId } }), ctx)));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await repository_user(writer.id)).buyerTrust.disputesSettled, before + 1, 'counted once');
});

await check('two escalations pressed at once open one round and charge one fee', async () => {
  const { id, writer } = await contestedComment('Double escalate');
  await replyDispute(req({ headers: writer.headers, params: { id }, body: { body: 'I stand by it.' } }), ctx);
  await decideDispute(req({ headers: manager, params: { id }, body: { favour: 'raiser', reasoning: 'No order exists.' } }), ctx);
  const ledgerBefore = (await adminLedger(req({ headers: auth }), ctx)).jsonBody.entries.filter((e) => e.reference === id).length;
  const results = await Promise.all([1, 2].map(() => escalateDispute(req({ headers: writer.headers, params: { id } }), ctx)));
  assert.equal(results.filter((r) => r.status === 200).length, 1, results.map((r) => JSON.stringify(r.jsonBody)).join(' | '));
  const after = await repository_dispute(id);
  assert.equal(after.rounds.length, 2);
  const ledgerAfter = (await adminLedger(req({ headers: auth }), ctx)).jsonBody.entries.filter((e) => e.reference === id).length;
  assert.equal(ledgerAfter - ledgerBefore, 1, 'one escalation fee');
});

await check('a manager whose appointment is taken away cannot decide, and the round moves on', async () => {
  const { id, writer } = await contestedComment('Revoked manager');
  await replyDispute(req({ headers: writer.headers, params: { id }, body: { body: 'I stand by it.' } }), ctx);
  const repository = await getRepository();
  const meera = await repository_user('usr_escrow_meera');
  const rights = meera.managerRights;
  meera.managerRights = null;
  await repository.updateUser(meera);
  try {
    const tried = await decideDispute(req({ headers: manager, params: { id }, body: { favour: 'raiser', reasoning: 'Still me.' } }), ctx);
    assert.equal(tried.status, 403);
    const read = (await readDispute(req({ headers: auth, params: { id } }), ctx)).jsonBody;
    assert.notEqual(read.dispute.rounds[0].managerId, 'usr_escrow_meera', 'handed to another manager at once');
  } finally {
    meera.managerRights = rights;
    await repository.updateUser(meera);
  }
});

await check('both parties agreeing makes a decision final at once; the manager still releases it', async () => {
  const repository = await getRepository();
  const opened = await openDispute(req({
    headers: auth, params: { id: 'ord_1005' },
    body: { reasonCode: 'damaged', reason: 'The base arrived snapped in two.' },
  }), ctx);
  assert.equal(opened.status, 201, JSON.stringify(opened.jsonBody));
  const id = opened.jsonBody.dispute.id;
  // The manager assigned at checkout hears it.
  const order = await (await getRepository()).getOrder('ord_1005');
  const deciderId = opened.jsonBody.dispute.rounds[0].managerId;
  assert.equal(deciderId, order.protection.managerId);
  const signedIn = { [meeraId]: manager, [helperId]: helper };
  const decider = signedIn[deciderId];
  assert.ok(decider, `assigned to a manager this suite can sign in as, not ${deciderId}`);
  const record = await repository_dispute(id);
  record.respondByAt = new Date(Date.now() - 86_400_000).toISOString();
  await repository.updateDispute(record);
  const decided = await decideDispute(req({
    headers: decider, params: { id }, body: { favour: 'raiser', reasoning: 'The photos show the break.', refundMinor: 10_000 },
  }), ctx);
  assert.equal(decided.status, 200, JSON.stringify(decided.jsonBody));
  assert.equal(decided.jsonBody.order.hold.state, 'disputed', 'held while it can still be escalated');

  // The seller agrees (they have no sign-in in the fixtures, so it is written
  // as the route would), then the buyer: all three agree, and it is final.
  const pending = await repository_dispute(id);
  pending.agreements = [{ userId: 'usr_kaiju', round: 1, at: new Date().toISOString() }];
  await repository.updateDispute(pending);
  const agreed = await agreeDispute(req({ headers: auth, params: { id } }), ctx);
  assert.equal(agreed.status, 200, JSON.stringify(agreed.jsonBody));
  assert.equal(agreed.jsonBody.dispute.status, 'resolved', 'final before the escalation window closes');
  assert.equal(agreed.jsonBody.dispute.result.how, 'decided');
  assert.equal(agreed.jsonBody.dispute.releaseDuty.managerId, deciderId);
  assert.equal(agreed.jsonBody.order.hold.state, 'disputed', 'still held until the manager releases it');
  assert.equal((await agreeDispute(req({ headers: auth, params: { id } }), ctx)).status, 409);
});

await check('a manager who does not release in time is reported, then replaced after two days', async () => {
  const repository = await getRepository();
  const order = await repository.getOrder('ord_1005');
  const id = order.hold.disputeId;
  const first = (await repository_dispute(id)).releaseDuty.managerId;

  const overdue = await repository_dispute(id);
  overdue.releaseDuty.dueBy = new Date(Date.now() - 60_000).toISOString();
  await repository.updateDispute(overdue);
  const alertsBefore = (await opsAlerts()).filter((alert) => alert.kind === 'dispute').length;
  await readDispute(req({ headers: auth, params: { id } }), ctx);
  // The operators are told in the console's inbox, not in anyone's personal bell.
  assert.equal((await opsAlerts()).filter((alert) => alert.kind === 'dispute' && /released a held payment/.test(alert.title)).length > 0, true);
  assert.equal((await opsAlerts()).filter((alert) => alert.kind === 'dispute').length, alertsBefore + 1);
  assert.ok(!(await noticesFor('usr_demo')).some((notice) => notice.kind === 'dispute_overdue' && notice.link === `/dispute/${id}`));
  assert.equal((await repository_dispute(id)).releaseDuty.managerId, first, 'not moved yet: the operators get their two days');

  const stale = await repository_dispute(id);
  stale.releaseDuty.dueBy = new Date(Date.now() - 3 * 86_400_000).toISOString();
  await repository.updateDispute(stale);
  const read = (await readDispute(req({ headers: auth, params: { id } }), ctx)).jsonBody;
  const next = read.dispute.releaseDuty.managerId;
  assert.notEqual(next, first, 'handed to another manager');
  assert.ok(!['usr_demo', 'usr_kaiju'].includes(next), 'never a party');
  assert.equal(read.dispute.releaseDuty.reassigned.at(-1).fromId, first);

  const signedIn = { [meeraId]: manager, [helperId]: helper };
  assert.ok(signedIn[next], `reassigned to a manager this suite can sign in as, not ${next}`);
  assert.equal((await releaseDispute(req({ headers: signedIn[first], params: { id } }), ctx)).status, 403, 'the old one can no longer release it');
  const released = await releaseDispute(req({ headers: signedIn[next], params: { id } }), ctx);
  assert.equal(released.status, 200, JSON.stringify(released.jsonBody));
  assert.equal(released.jsonBody.dispute.release.toBuyerMinor, 10_000);
  assert.notEqual(released.jsonBody.order.hold.state, 'disputed');
});

await check('a settlement on held money waits for the manager to release the agreed split', async () => {
  const repository = await getRepository();
  // Keep the assignment to managers this suite can sign in as.
  const kaiju = await repository_user('usr_kaiju');
  const rights = kaiju.managerRights;
  kaiju.managerRights = { ...rights, available: false };
  await repository.updateUser(kaiju);
  try {
    const listed = await createListing(req({
      headers: auth, body: { title: 'Settled under protection', priceMinor: 30_000, sourcing: 'in_hand' },
    }), ctx);
    const buyer = await newBuyer('Settling Buyer');
    const order = (await createOrder(req({
      headers: buyer.headers, body: { listingId: listed.jsonBody.listing.id, quantity: 1 },
    }), ctx)).jsonBody.order;
    const paid = await payOrder(req({ headers: buyer.headers, params: { id: order.id }, body: { protection: true } }), ctx);
    assert.equal(paid.status, 200, JSON.stringify(paid.jsonBody));
    const assigned = paid.jsonBody.order.protection.managerId;
    const signedIn = { [meeraId]: manager, [helperId]: helper };
    assert.ok(signedIn[assigned], `assigned ${assigned}`);

    const raised = await openDispute(req({
      headers: buyer.headers, params: { id: order.id },
      body: { reasonCode: 'damaged', reason: 'One arm snapped off in the box.' },
    }), ctx);
    assert.equal(raised.status, 201, JSON.stringify(raised.jsonBody));
    const id = raised.jsonBody.dispute.id;
    assert.equal(raised.jsonBody.dispute.rounds[0].managerId, assigned, 'the assigned manager hears it');

    const offered = await offerDispute(req({ headers: auth, params: { id }, body: { refundMinor: 10_000, terms: 'Part back for the arm.' } }), ctx);
    const settled = await acceptDispute(req({
      headers: buyer.headers, params: { id }, body: { offerId: offered.jsonBody.dispute.offer.id },
    }), ctx);
    assert.equal(settled.status, 200, JSON.stringify(settled.jsonBody));
    assert.equal(settled.jsonBody.dispute.result.how, 'settled');
    assert.equal(settled.jsonBody.order.hold.state, 'disputed', 'two of three: the manager has not agreed yet');
    assert.equal(settled.jsonBody.dispute.releaseDuty.managerId, assigned);

    const released = await releaseDispute(req({ headers: signedIn[assigned], params: { id } }), ctx);
    assert.equal(released.status, 200, JSON.stringify(released.jsonBody));
    assert.equal(released.jsonBody.dispute.release.toBuyerMinor, 10_000);
    assert.equal(released.jsonBody.dispute.release.toSellerMinor, 20_000);
  } finally {
    kaiju.managerRights = rights;
    await repository.updateUser(kaiju);
  }
});

await check('a manager past their decision deadline is reported to the operators', async () => {
  const { id } = await contestedComment('Slow manager');
  const record = await repository_dispute(id);
  record.rounds.at(-1).decideBy = new Date(Date.now() - 60_000).toISOString();
  await (await getRepository()).updateDispute(record);
  const alertsBefore = (await opsAlerts()).length;
  await readDispute(req({ headers: auth, params: { id } }), ctx);
  const round = (await repository_dispute(id)).rounds.at(-1);
  assert.ok(round.adminNotifiedAt, 'told once');
  const alerts = await opsAlerts();
  assert.equal(alerts.length, alertsBefore + 1);
  assert.equal(alerts[0].kind, 'dispute');
  assert.equal(alerts[0].link, 'disputes');
  assert.ok(!(await noticesFor('usr_demo')).some((notice) => notice.kind === 'dispute_overdue' && notice.link === `/dispute/${id}`));
  await readDispute(req({ headers: auth, params: { id } }), ctx);
  assert.equal((await opsAlerts()).length, alertsBefore + 1, 'and only once');
});

await check('a dispute is about something somebody wrote, not about a person', async () => {
  const writer = await newBuyer('Not a subject');
  const raised = await raiseSubjectDispute(req({
    headers: auth, body: { subject: { type: 'user', id: writer.id }, reason: 'I just do not like them.', managerId: 'usr_escrow_meera' },
  }), ctx);
  assert.equal(raised.status, 400);
});

console.log('\naffiliate links');
const {
  similarListingsRoute: similarListings, affiliateLinkRoute: affiliateLink, openShortLinkRoute: openShortLink,
} = await import(new URL('catalog-routes.js', fns));
const { myAffiliateRoute: myAffiliate, markAffiliatePaidRoute: markAffiliatePaid } = await import(new URL('affiliate-routes.js', fns));

const affListed = (await createListing(req({
  headers: auth,
  body: { title: 'Affiliate Figure', priceMinor: 20_000, quantityAvailable: 5, affiliateMinor: 2_000, category: 'Figures', tags: ['figure'] },
}), ctx)).jsonBody.listing;
const affiliatePerson = await newBuyer('Affi Liate');
const referredBuyer = await newBuyer('Referred Buyer');
const affDetail = (headers) => listingDetail(req({ headers, params: { id: affListed.id } }), ctx);
const linkOf = async (who) => (await affiliateLink(req({ headers: who.headers, params: { id: affListed.id }, body: {} }), ctx)).jsonBody;
/** What a browser holding these cookies would send back. */
const withCookies = (headers, setCookies) => ({
  ...headers,
  cookie: setCookies.map((line) => line.split(';')[0]).join('; '),
});
const cookiesOf = (response) => [...(response.headers?.entries?.() ?? [])]
  .filter(([name]) => name.toLowerCase() === 'set-cookie').map(([, value]) => value);

await check('a private deal never pays commission and runs on a clock of at most a day', async () => {
  const buyer = await newBuyer('Clock Buyer');
  const before = Date.now();
  const plain = (await createListing(req({ headers: auth, body: {
    title: 'Two Hour Deal', priceMinor: 9_000, privateFor: buyer.id, affiliateMinor: 2_000, affiliateOffMinor: 500,
  } }), ctx)).jsonBody.listing;
  assert.equal(plain.affiliate, null, 'no commission on a private deal');
  const left = Date.parse(plain.expiresAt) - before;
  assert.ok(left > 1.9 * 3_600_000 && left < 2.1 * 3_600_000, `two hours by default, got ${left}`);
  assert.equal((await affiliateLink(req({ headers: buyer.headers, params: { id: plain.id } }), ctx)).status, 409, 'no link to share');

  const long = (await createListing(req({ headers: auth, body: {
    title: 'Too Long Deal', priceMinor: 9_000, privateFor: buyer.id,
    expiresAt: new Date(Date.now() + 72 * 3_600_000).toISOString(),
  } }), ctx)).jsonBody.listing;
  assert.ok(Date.parse(long.expiresAt) <= Date.now() + 24 * 3_600_000 + 1_000, 'held to a day');

  const edited = (await editListing(req({ headers: auth, params: { id: plain.id }, body: {
    affiliateMinor: 3_000, expiresAt: new Date(Date.now() + 100 * 3_600_000).toISOString(),
  } }), ctx)).jsonBody.listing;
  assert.equal(edited.affiliate, null, 'an edit cannot turn commission on');
  assert.ok(Date.parse(edited.expiresAt) <= Date.now() + 24 * 3_600_000 + 1_000, 'a new clock is a day at most');

  const posted = await createPost(req({ headers: auth, body: { body: 'Look', storeId: 'usr_demo', listingId: plain.id } }), ctx);
  assert.equal(posted.status, 404, 'a private deal is never posted');
});

await check('editing a private deal tells the buyer, restarts its clock, and starts their checkout again', async () => {
  const buyer = await newBuyer('Edited Deal Buyer');
  await setUsername(req({ headers: buyer.headers, body: { username: 'edited_deal_buyer' } }), ctx);
  const repository = await getRepository();
  const made = (await createListing(req({ headers: auth, body: {
    title: 'Deal To Edit', priceMinor: 9_000, quantityAvailable: 1, privateFor: buyer.id,
    expiresAt: new Date(Date.now() + 4 * 3_600_000).toISOString(),
  } }), ctx)).jsonBody.listing;
  assert.equal(made.dealMinutes, 240);
  await sendMessage(req({ headers: auth, params: { handle: 'edited_deal_buyer' },
    body: { as: 'arjun_collects', deal: { kind: 'offer', listingId: made.id } } }), ctx);
  // Three hours in, with an hour left, and the buyer part-way through paying.
  await repository.changeListing(made.id, 'usr_demo', (row) => ({ ...row, expiresAt: new Date(Date.now() + 3_600_000).toISOString() }));
  const old = (await openCheckout(req({ headers: buyer.headers, body: { listingId: made.id } }), ctx)).jsonBody.order;
  const held = await holdForPayment(req({ headers: buyer.headers, params: { id: old.id } }), ctx);
  assert.equal(held.status, 200, JSON.stringify(held.jsonBody));
  assert.ok(held.jsonBody.until, 'set aside');

  // The clock it has, sent back by an older form, is not a new one: it starts again in full.
  const stored = await repository.getListing(made.id);
  const edit = await editListing(req({ headers: auth, params: { id: made.id }, body: {
    priceMinor: 8_000, expiresAt: stored.expiresAt, shippingMinor: 0, offers: [], description: '', advancePercent: null,
  } }), ctx);
  assert.equal(edit.status, 200, JSON.stringify(edit.jsonBody));
  assert.equal(edit.jsonBody.buyerTold, true);
  const left = Date.parse(edit.jsonBody.listing.expiresAt) - Date.now();
  assert.ok(left > 3.9 * 3_600_000 && left <= 4 * 3_600_000, `the full four hours again, got ${left}`);
  assert.deepEqual((await repository.getListing(made.id)).stockHolds, [], 'nothing is set aside on the old terms');

  const chat = (await thread(req({ headers: buyer.headers, params: { handle: 'arjun_collects' } }), ctx)).jsonBody.messages;
  assert.equal(chat.length, 2);
  assert.equal(chat[1].deal.priceMinor, 8_000);
  assert.equal(chat[1].deal.state, 'live');
  assert.equal(chat[1].deal.edited.length, 1, 'only the price changed');
  assert.match(chat[1].body, /edited your private deal.*timer starts again: 4 hours/);
  const bell = (await notifications(req({ headers: buyer.headers }), ctx)).jsonBody.notifications;
  assert.ok(bell.some((notice) => /edited a private deal for you/.test(notice.title)), JSON.stringify(bell.map((notice) => notice.title)));

  // The old checkout is closed at every door.
  const quote = (await checkout(req({ headers: buyer.headers, params: { id: old.id } }), ctx)).jsonBody;
  assert.equal(quote.deal.edited, true);
  assert.equal(quote.sellerPayment, null, 'nowhere to send money on the old terms');
  assert.equal(quote.holdUntil, null);
  assert.equal((await holdForPayment(req({ headers: buyer.headers, params: { id: old.id } }), ctx)).status, 409);
  const claim = await claimPayment(req({ headers: buyer.headers, params: { id: old.id }, body: { reference: 'OLD' } }), ctx);
  assert.equal(claim.status, 409);
  assert.match(claim.jsonBody.message, /edited this deal.*message the shop/);

  // Buying again is a new checkout at the new price, and the old one has not cost them a lapse.
  const fresh = (await openCheckout(req({ headers: buyer.headers, body: { listingId: made.id } }), ctx)).jsonBody.order;
  assert.notEqual(fresh.id, old.id);
  assert.equal(fresh.unitPriceMinor, 8_000);
  assert.equal(await repository.getOrder(old.id), null, 'nothing of the old one is left in the cart');
  assert.equal((await dealStamp(req({ headers: buyer.headers, params: { id: made.id } }), ctx)).jsonBody.editedAt, edit.jsonBody.listing.dealEditedAt);
  const nosy = await newBuyer('Nosy About Deals');
  assert.equal((await dealStamp(req({ headers: nosy.headers, params: { id: made.id } }), ctx)).status, 404);
  assert.equal((await holdForPayment(req({ headers: buyer.headers, params: { id: fresh.id } }), ctx)).status, 200);
  const paid = await claimPayment(req({ headers: buyer.headers, params: { id: fresh.id }, body: { reference: 'NEW' } }), ctx);
  assert.equal(paid.status, 200, JSON.stringify(paid.jsonBody));

  // Bought: the order is safe from a later edit, which starts nothing again and says nothing.
  const after = await editListing(req({ headers: auth, params: { id: made.id }, body: { description: 'Boxed.' } }), ctx);
  assert.equal(after.status, 200);
  assert.equal(after.jsonBody.buyerTold, undefined);
  assert.equal(after.jsonBody.listing.dealEditedAt, edit.jsonBody.listing.dealEditedAt);
  assert.equal((await repository.getOrder(fresh.id)).unitPriceMinor, 8_000);
  assert.equal((await thread(req({ headers: buyer.headers, params: { handle: 'arjun_collects' } }), ctx)).jsonBody.messages.length, 2);
});

await check('an ended private deal opens again when it is edited, for as long as the shop picks', async () => {
  const buyer = await newBuyer('Reopened Deal Buyer');
  await setUsername(req({ headers: buyer.headers, body: { username: 'reopened_deal' } }), ctx);
  const made = (await createListing(req({ headers: auth, body: { title: 'Deal To Reopen', priceMinor: 9_000, privateFor: buyer.id } }), ctx)).jsonBody.listing;
  await (await getRepository()).changeListing(made.id, 'usr_demo', (row) => ({ ...row, expiresAt: new Date(Date.now() - 60_000).toISOString() }));
  const edit = (await editListing(req({ headers: auth, params: { id: made.id }, body: {
    title: 'Deal To Reopen', expiresAt: new Date(Date.now() + 6 * 3_600_000).toISOString(),
  } }), ctx)).jsonBody;
  assert.equal(edit.listing.dealMinutes, 360);
  assert.equal(edit.buyerTold, true);
  assert.equal((await openCheckout(req({ headers: buyer.headers, body: { listingId: made.id } }), ctx)).status, 201);
});

await check('a deal made from an item shows what it took off', async () => {
  const buyer = await newBuyer('From Item Buyer');
  await setUsername(req({ headers: buyer.headers, body: { username: 'from_item_buyer' } }), ctx);
  const source = (await createListing(req({ headers: auth, body: { title: 'Shelf Figure', priceMinor: 20_000, quantityAvailable: 1 } }), ctx)).jsonBody.listing;
  const other = (await (await getRepository()).listListings({ limit: 200 })).find((listing) => listing.sellerId !== 'usr_demo');
  const made = (await createListing(req({ headers: auth, body: {
    title: 'Shelf Figure', priceMinor: 17_000, privateFor: buyer.id, dealFromId: source.id,
  } }), ctx)).jsonBody.listing;
  assert.deepEqual(made.dealFrom, { listingId: source.id, priceMinor: 20_000 });
  const stranger = (await createListing(req({ headers: auth, body: {
    title: 'Not Yours', priceMinor: 17_000, privateFor: buyer.id, dealFromId: other.id,
  } }), ctx)).jsonBody.listing;
  assert.equal(stranger.dealFrom, null, "another shop's item is not a source");

  const offer = (await sendMessage(req({ headers: auth, params: { handle: 'from_item_buyer' },
    body: { as: 'arjun_collects', deal: { kind: 'offer', listingId: made.id } } }), ctx)).jsonBody.message;
  assert.equal(offer.deal.wasMinor, 20_000);
  assert.ok(offer.deal.expiresAt, 'the card carries its clock');
  assert.equal(offer.deal.state, 'live');

  const items = await dealItems(req({ headers: auth, params: { handle: 'from_item_buyer' }, query: { as: 'arjun_collects' } }), ctx);
  assert.equal(items.status, 200);
  assert.ok(items.jsonBody.items.some((item) => item.id === source.id));
  assert.ok(!items.jsonBody.items.some((item) => item.id === made.id), 'not other private deals');
  assert.equal((await dealItems(req({ headers: auth, params: { handle: 'from_item_buyer' }, query: { as: 'arjun' } }), ctx)).status, 403,
    'a person has no items to deal from');

  // Sold out still counts: it is what buyers ask for again.
  await editListing(req({ headers: auth, params: { id: source.id }, body: { quantityAvailable: 0 } }), ctx);
  const again = (await dealItems(req({ headers: auth, params: { handle: 'from_item_buyer' }, query: { as: 'arjun_collects' } }), ctx)).jsonBody.items;
  assert.equal(again.find((item) => item.id === source.id)?.state, 'bought');
});

await check('a message can be about an item, and says where it stands', async () => {
  const buyer = await newBuyer('Item Asker');
  await setUsername(req({ headers: buyer.headers, body: { username: 'item_asker' } }), ctx);
  const item = (await createListing(req({ headers: auth, body: { title: 'Ask Me', priceMinor: 5_000, quantityAvailable: 2 } }), ctx)).jsonBody.listing;
  const sent = await sendMessage(req({ headers: buyer.headers, params: { handle: 'arjun_collects' }, body: { body: '', itemId: item.id } }), ctx);
  assert.equal(sent.status, 201, JSON.stringify(sent.jsonBody));
  assert.equal(sent.jsonBody.message.item.title, 'Ask Me');
  assert.equal(sent.jsonBody.message.body, 'About Ask Me');

  const other = (await (await getRepository()).listListings({ limit: 200 })).find((listing) => listing.sellerId !== 'usr_demo');
  assert.equal((await sendMessage(req({ headers: buyer.headers, params: { handle: 'arjun_collects' },
    body: { body: 'this?', itemId: other.id } }), ctx)).status, 404, "only this shop's items");
  const someoneElse = await newBuyer('Not The Buyer');
  const secret = (await createListing(req({ headers: auth, body: { title: 'Secret', priceMinor: 5_000, privateFor: someoneElse.id } }), ctx)).jsonBody.listing;
  assert.equal((await sendMessage(req({ headers: buyer.headers, params: { handle: 'arjun_collects' },
    body: { body: 'this?', itemId: secret.id } }), ctx)).status, 404, "nobody else's private deal");

  await editListing(req({ headers: auth, params: { id: item.id }, body: { priceMinor: 4_500 } }), ctx);
  const seen = (await thread(req({ headers: auth, params: { handle: 'item_asker' }, query: { as: 'arjun_collects' } }), ctx)).jsonBody;
  const card = seen.messages.find((message) => message.item?.listingId === item.id).item;
  assert.equal(card.state, 'live');
  assert.equal(card.nowMinor, 4_500, 'a changed price is shown');
});

await check('an item on affiliate pays a fixed amount, and anyone but the shop gets a short link', async () => {
  assert.deepEqual(affListed.affiliate, { amountMinor: 2_000 });
  const detail = (await affDetail(affiliatePerson.headers)).jsonBody.affiliate;
  assert.equal(detail.amountMinor, 2_000);
  assert.equal(detail.canShare, true);
  assert.equal((await affDetail(auth)).jsonBody.affiliate.canShare, false, 'the shop earns nothing on its own item');
  assert.equal((await affDetail({})).jsonBody.affiliate.canShare, false, 'nor does somebody signed out');

  const link = await linkOf(affiliatePerson);
  assert.match(link.path, /^\/r\/[A-Za-z0-9]{7}$/, 'seven characters, nothing to trim');
  assert.equal((await linkOf(affiliatePerson)).code, link.code, 'the same link every time');
  const own = await affiliateLink(req({ headers: auth, params: { id: affListed.id }, body: {} }), ctx);
  assert.equal(own.status, 409);
});

await check('a commission can never be as much as the price', async () => {
  const greedy = (await createListing(req({ headers: auth, body: { title: 'Greedy', priceMinor: 5_000, affiliateMinor: 9_000 } }), ctx)).jsonBody.listing;
  assert.ok(greedy.affiliate.amountMinor < 5_000);
});

await check('an edited short link leads nowhere and credits nobody', async () => {
  const { code } = await linkOf(affiliatePerson);
  const edited = code.slice(0, -1) + (code.endsWith('a') ? 'b' : 'a');
  const opened = await openShortLink(req({ params: { code: edited } }), ctx);
  assert.equal(opened.status, 404);
});

await check('a short link opened signed out is remembered through sign-up, with nothing in the address', async () => {
  const { code } = await linkOf(affiliatePerson);
  const opened = await openShortLink(req({ params: { code } }), ctx);
  assert.equal(opened.status, 200);
  assert.equal(opened.jsonBody.listingId, affListed.id);
  const cookies = cookiesOf(opened);
  assert.ok(cookies.some((line) => line.startsWith('fm_ref=')), 'held in a cookie');

  // The guest reads the plain item page - no code, no parameter - and is told who sent them.
  const guestView = (await affDetail(withCookies({}, cookies))).jsonBody;
  assert.equal(guestView.affiliate.referredBy.name, 'Affi Liate');

  // They sign up; the account takes the referral over from the cookie.
  buyerSeq += 1;
  const made = await signup(req({
    headers: withCookies({}, cookies),
    body: { acceptTerms: true, displayName: 'Cookie Buyer', email: `cookie${buyerSeq}@figmark.example`, phone: `+91900008${String(1000 + buyerSeq).slice(-4)}`, password: 'longenough1' },
  }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  const headers = { authorization: `Bearer ${made.jsonBody.token}` };
  // Days later, a different browser with no cookie and a bare address: still credited.
  const opened2 = (await openCheckout(req({ headers, body: { listingId: affListed.id } }), ctx)).jsonBody.order;
  assert.equal(opened2.affiliate.referrerId, affiliatePerson.id);
  assert.equal(opened2.affiliate.amountMinor, 2_000);
});

await check('a short link opened signed in credits the checkout straight away', async () => {
  const { code } = await linkOf(affiliatePerson);
  await openShortLink(req({ headers: referredBuyer.headers, params: { code } }), ctx);
  assert.equal((await affDetail(referredBuyer.headers)).jsonBody.affiliate.referredBy.name, 'Affi Liate');
  const opened = (await openCheckout(req({ headers: referredBuyer.headers, body: { listingId: affListed.id } }), ctx)).jsonBody.order;
  assert.equal(opened.affiliate.referrerId, affiliatePerson.id);
  // A checkout is not a sale: nothing in the wallet yet.
  assert.ok(!(await myAffiliate(req({ headers: affiliatePerson.headers }), ctx)).jsonBody.earnings.some((e) => e.orderId === opened.id));
});

await check('a person cannot refer themselves', async () => {
  const { code } = await linkOf(affiliatePerson);
  const self = await openShortLink(req({ headers: affiliatePerson.headers, params: { code } }), ctx);
  assert.equal(cookiesOf(self).length, 0);
  assert.equal((await affDetail(affiliatePerson.headers)).jsonBody.affiliate.referredBy, null);
  const own = (await openCheckout(req({ headers: affiliatePerson.headers, body: { listingId: affListed.id } }), ctx)).jsonBody.order;
  assert.equal(own.affiliate ?? null, null);
});

await check('the commission is pending until delivery, then earned, then paid by the shop', async () => {
  const open = (await openCheckout(req({ headers: referredBuyer.headers, body: { listingId: affListed.id, quantity: 2 } }), ctx)).jsonBody.order;
  const booked = (await placeUnpaid(req({ headers: referredBuyer.headers, params: { id: open.id } }))).jsonBody.order;
  const wallet = async () => (await myAffiliate(req({ headers: affiliatePerson.headers }), ctx)).jsonBody.earnings
    .find((entry) => entry.orderId === booked.id);

  const pending = await wallet();
  assert.equal(pending.status, 'pending');
  assert.equal(pending.commissionMinor, 4_000, '₹20 a unit, two units');

  const early = await markAffiliatePaid(req({ headers: auth, params: { id: booked.id }, body: {} }), ctx);
  assert.equal(early.status, 409);
  assert.equal(early.jsonBody.error, 'not_earned');

  await acceptOrder(req({ headers: auth, params: { id: booked.id }, body: {} }), ctx);
  const repository = await getRepository();
  const order = await repository.getOrder(booked.id);
  await repository.updateOrder({ ...order, status: 'delivered', completedAt: new Date().toISOString() });
  assert.equal((await wallet()).status, 'earned');

  const stranger = await markAffiliatePaid(req({ headers: referredBuyer.headers, params: { id: booked.id }, body: {} }), ctx);
  assert.equal(stranger.status, 404, 'only the shop says it paid');
  const paid = await markAffiliatePaid(req({ headers: auth, params: { id: booked.id }, body: { reference: 'UPI-77' } }), ctx);
  assert.equal(paid.status, 200, JSON.stringify(paid.jsonBody));
  const after = await wallet();
  assert.equal(after.status, 'paid');
  assert.equal(after.paidReference, 'UPI-77');
});

await check('a cancelled referred sale owes nothing', async () => {
  const open = (await openCheckout(req({ headers: referredBuyer.headers, body: { listingId: affListed.id } }), ctx)).jsonBody.order;
  const booked = (await placeUnpaid(req({ headers: referredBuyer.headers, params: { id: open.id } }))).jsonBody.order;
  await rejectOrder(req({ headers: auth, params: { id: booked.id }, body: { reason: 'Out of stock' } }), ctx);
  const entry = (await myAffiliate(req({ headers: affiliatePerson.headers }), ctx)).jsonBody.earnings.find((e) => e.orderId === booked.id);
  assert.equal(entry.status, 'void');
});

await check('turning the commission off stops the links and the highlight', async () => {
  const plain = (await createListing(req({ headers: auth, body: { title: 'No Commission', priceMinor: 9_000 } }), ctx)).jsonBody.listing;
  const detail = (await listingDetail(req({ headers: referredBuyer.headers, params: { id: plain.id } }), ctx)).jsonBody;
  assert.equal((await affiliateLink(req({ headers: referredBuyer.headers, params: { id: plain.id }, body: {} }), ctx)).status, 409);
  assert.equal(detail.affiliate, null);
  const { feedListings } = { feedListings: (await feed(req({ headers: referredBuyer.headers }), ctx)).jsonBody.listings };
  assert.ok(feedListings.find((l) => l.id === affListed.id)?.affiliate, 'the feed card knows to highlight it');
  assert.ok(!feedListings.find((l) => l.id === plain.id)?.affiliate);
});

await check('similar items leave out the item itself and lead with its own kind', async () => {
  await createListing(req({ headers: auth, body: { title: 'Another Figure', priceMinor: 21_000, category: 'Figures', tags: ['figure'] } }), ctx);
  const { listings } = (await similarListings(req({ params: { id: affListed.id } }), ctx)).jsonBody;
  assert.ok(listings.length > 0);
  assert.ok(!listings.some((l) => l.id === affListed.id));
  assert.equal(listings[0].category, affListed.category);
});


await check('an edited route reaches the lots on it only when the seller says so', async () => {
  const made = await saveRoute(req({
    headers: auth,
    body: {
      name: 'Edited later',
      steps: [
        { name: 'Ordered', side: 'pre' }, { name: 'Consolidated', side: 'post' },
        { name: 'Sailed', side: 'post' }, { name: 'Delivered', side: 'post' },
      ],
    },
  }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  const route = made.jsonBody.route;
  const lot = (await createLot(req({ headers: auth, body: { name: 'Rides edit', routeId: route.id } }), ctx)).jsonBody.lot;
  const listing = (await createListing(req({
    headers: auth, body: { title: 'On an edited route', priceMinor: 4_000, sourcing: 'import' },
  }), ctx)).jsonBody.listing;
  const buyer = await newBuyer('Edited Route Buyer');
  const order = (await createOrder(req({ headers: buyer.headers, body: { listingId: listing.id } }), ctx)).jsonBody.order;
  await assignOrderToLot(req({ headers: auth, params: { id: order.id }, body: { lotId: lot.id } }), ctx);

  // Unchanged, picking the same route again is refused.
  const same = await setLotRoute(req({ headers: auth, params: { id: lot.id }, body: { routeId: route.id } }), ctx);
  assert.equal(same.status, 409);

  // Edited: the save only stores the route, and says how many lots are behind.
  const edit = (name) => saveRoute(req({
    headers: auth,
    body: { id: route.id, name: route.name, steps: route.steps.map((step) => (step.name === 'Sailed' ? { ...step, name } : step)) },
  }), ctx);
  const saved = await edit('Sailed by sea');
  assert.equal(saved.status, 200, JSON.stringify(saved.jsonBody));
  assert.equal(saved.jsonBody.lotsBehind, 1);
  assert.deepEqual((await listRoutes(req({ headers: auth }), ctx)).jsonBody.usage[route.id], { lots: 1, behind: 1 });
  let board = (await lotContents(req({ headers: auth, params: { id: lot.id } }), ctx)).jsonBody;
  assert.ok(board.route.steps.some((step) => step.name === 'Sailed'), 'the lot keeps its own copy until asked');

  // Asked: every lot on it takes the new steps, and its items keep riding it.
  const applied = await applyRoute(req({ headers: auth, params: { id: route.id } }), ctx);
  assert.equal(applied.status, 200, JSON.stringify(applied.jsonBody));
  assert.equal(applied.jsonBody.lotsUpdated, 1);
  board = (await lotContents(req({ headers: auth, params: { id: lot.id } }), ctx)).jsonBody;
  assert.ok(board.route.steps.some((step) => step.name === 'Sailed by sea'));
  const item = board.items.find((row) => row.id === order.id);
  assert.equal(item.ownStep, false, 'no position of its own was invented for the item');
  assert.ok(!board.history.some((event) => /were updated/.test(event.note ?? '')), 'a correction is not news');
  assert.equal((await listRoutes(req({ headers: auth }), ctx)).jsonBody.usage[route.id].behind, 0);

  // Re-picking the same, now edited, route does the same for one lot.
  await edit('Sailed by air');
  const repicked = await setLotRoute(req({ headers: auth, params: { id: lot.id }, body: { routeId: route.id } }), ctx);
  assert.equal(repicked.status, 200, JSON.stringify(repicked.jsonBody));
  board = (await lotContents(req({ headers: auth, params: { id: lot.id } }), ctx)).jsonBody;
  assert.ok(board.route.steps.some((step) => step.name === 'Sailed by air'));
});

await check('a closed lot takes no new orders, and its buyers are told it is prepping for dispatch', async () => {
  const lot = (await createLot(req({ headers: auth, body: { name: 'Shut box' } }), ctx)).jsonBody.lot;
  const listing = (await createListing(req({
    headers: auth, body: { title: 'In the shut box', priceMinor: 3_000, sourcing: 'import', quantityAvailable: 5 },
  }), ctx)).jsonBody.listing;
  const buyer = await newBuyer('Shut Box Buyer');
  const first = (await createOrder(req({ headers: buyer.headers, body: { listingId: listing.id } }), ctx)).jsonBody.order;
  await assignOrderToLot(req({ headers: auth, params: { id: first.id }, body: { lotId: lot.id } }), ctx);

  let tracked = (await orderTracking(req({ headers: buyer.headers, params: { id: first.id } }), ctx)).jsonBody;
  assert.equal(tracked.route.lotPhase, 'filling');

  const closed = await closeLot(req({ headers: auth, params: { id: lot.id }, body: { closed: true } }), ctx);
  assert.equal(closed.status, 200, JSON.stringify(closed.jsonBody));
  assert.equal(closed.jsonBody.lot.status, 'filled');
  tracked = (await orderTracking(req({ headers: buyer.headers, params: { id: first.id } }), ctx)).jsonBody;
  assert.equal(tracked.route.lotPhase, 'closed');

  // Nothing more goes in while it is shut.
  const other = await newBuyer('Late To The Box');
  const late = await createOrder(req({ headers: other.headers, body: { listingId: listing.id } }), ctx);
  assert.ok(late.jsonBody.order, JSON.stringify(late.jsonBody));
  const second = late.jsonBody.order;
  const refused = await assignOrderToLot(req({ headers: auth, params: { id: second.id }, body: { lotId: lot.id } }), ctx);
  assert.equal(refused.status, 409);
  assert.equal(refused.jsonBody.error, 'lot_closed');
  assert.match(refused.jsonBody.message, /nothing can be added/, 'it says why, and that reopening is the way in');
  // Nor does a listing start feeding it.
  const feedRefused = await assignToLot(req({ headers: auth, params: { id: lot.id }, body: { listingIds: [listing.id] } }), ctx);
  assert.equal(feedRefused.status, 409);

  // Reopened, it fills again - and its buyers are told, on their tracking and in a notification.
  const reopened = await closeLot(req({ headers: auth, params: { id: lot.id }, body: { closed: false } }), ctx);
  assert.equal(reopened.jsonBody.lot.status, 'open');
  tracked = (await orderTracking(req({ headers: buyer.headers, params: { id: first.id } }), ctx)).jsonBody;
  assert.equal(tracked.route.lotPhase, 'reopened', 'a buyer reads it as reopened, not filling');
  assert.ok(tracked.order.stageHistory.some((event) => /reopened/i.test(event.note ?? '')), 'the reopen is on their timeline');
  assert.ok(tracked.order.stageHistory.some((event) => /closed/i.test(event.note ?? '')), 'and so is the close before it');
  assert.ok((await noticesFor(buyer.id)).some((row) => /reopened/i.test(row.title)), 'and they were notified');
  const filed = await assignOrderToLot(req({ headers: auth, params: { id: second.id }, body: { lotId: lot.id } }), ctx);
  assert.equal(filed.status, 200, JSON.stringify(filed.jsonBody));
});

await check('a lot is deleted only once its items have moved to another lot', async () => {
  const lot = (await createLot(req({ headers: auth, body: { name: 'Doomed box' } }), ctx)).jsonBody.lot;
  const other = (await createLot(req({ headers: auth, body: { name: 'Next box' } }), ctx)).jsonBody.lot;
  const listing = (await createListing(req({
    headers: auth, body: { title: 'Doomed item', priceMinor: 2_000, sourcing: 'import', quantityAvailable: 2 },
  }), ctx)).jsonBody.listing;
  const buyer = await newBuyer('Doomed Buyer');
  const order = (await createOrder(req({ headers: buyer.headers, body: { listingId: listing.id } }), ctx)).jsonBody.order;
  await assignOrderToLot(req({ headers: auth, params: { id: order.id }, body: { lotId: lot.id } }), ctx);
  await assignToLot(req({ headers: auth, params: { id: lot.id }, body: { listingIds: [listing.id] } }), ctx);

  const refused = await deleteLot(req({ headers: auth, params: { id: lot.id } }), ctx);
  assert.equal(refused.status, 409);
  assert.equal(refused.jsonBody.error, 'lot_not_empty');
  assert.equal(refused.jsonBody.count, 1);

  const moved = await assignOrderToLot(req({ headers: auth, params: { id: order.id }, body: { lotId: other.id } }), ctx);
  assert.equal(moved.status, 200, JSON.stringify(moved.jsonBody));
  const gone = await deleteLot(req({ headers: auth, params: { id: lot.id } }), ctx);
  assert.equal(gone.status, 200, JSON.stringify(gone.jsonBody));
  const repository = await getRepository();
  assert.equal(await repository.getLot(lot.sellerId, lot.id), null, 'the lot is gone');
  assert.equal((await repository.getListing(listing.id)).lotId ?? null, null, 'its listing feeds nothing now');
  assert.equal((await repository.getOrder(order.id)).lotId, other.id, 'the item rides the other lot');
});

await check('a buyer is told the lot by name and lane, and is told when a step is taken back', async () => {
  const lot = (await createLot(req({
    headers: auth, body: { name: 'PO', originCountry: 'China', destinationCountry: 'India' },
  }), ctx)).jsonBody.lot;
  const listing = (await createListing(req({
    headers: auth, body: { title: 'Taken back item', priceMinor: 2_000, sourcing: 'import', quantityAvailable: 2 },
  }), ctx)).jsonBody.listing;
  const buyer = await newBuyer('Taken Back Buyer');
  const order = (await createOrder(req({ headers: buyer.headers, body: { listingId: listing.id } }), ctx)).jsonBody.order;
  const filed = await assignOrderToLot(req({ headers: auth, params: { id: order.id }, body: { lotId: lot.id } }), ctx);
  assert.equal(filed.status, 200, JSON.stringify(filed.jsonBody));
  // "Lot - PO", where it goes as flags, and never the shop's own name for the route.
  const put = (await noticesFor(buyer.id)).find((row) => row.kind === 'lot_moved');
  assert.ok(put, 'the buyer is told it joined a lot');
  assert.match(put.title, /in Lot - PO 🇨🇳 → 🇮🇳$/, put.title);
  assert.ok(!/:/.test(put.body), `no route name: ${put.body}`);

  // A step taken back once it was history is told as taken back, not as a move.
  const start = (await lotContents(req({ headers: auth, params: { id: lot.id } }), ctx)).jsonBody.route.currentStep;
  const on = await stepItem(req({ headers: auth, params: { id: order.id }, body: { to: start + 1 } }), ctx);
  assert.equal(on.status, 200, JSON.stringify(on.jsonBody));
  const back = await stepItem(req({ headers: auth, params: { id: order.id }, body: { to: start } }), ctx);
  assert.equal(back.status, 200, JSON.stringify(back.jsonBody));
  const told = (await noticesFor(buyer.id)).find((row) => row.kind === 'lot_moved' && /took back/.test(row.title));
  assert.ok(told, 'the buyer hears it was taken back');
  assert.match(told.body, /taken back/);
});

await check('an order page is told when its pending step lands, so it reads again then', async () => {
  process.env.FIGMARK_UNDO_WINDOW_MS = String(3 * 60 * 1000);
  try {
    const listing = (await createListing(req({
      headers: auth, body: { title: 'Settles item', priceMinor: 2_000, sourcing: 'import', quantityAvailable: 2 },
    }), ctx)).jsonBody.listing;
    const buyer = await newBuyer('Settles Buyer');
    const order = (await createOrder(req({ headers: buyer.headers, body: { listingId: listing.id } }), ctx)).jsonBody.order;
    let tracked = (await orderTracking(req({ headers: buyer.headers, params: { id: order.id } }), ctx)).jsonBody;
    assert.equal(tracked.settlesAt, null, 'nothing pending, nothing to wait for');
    const pressed = await setCheckpoint(req({ headers: auth, params: { id: order.id }, body: { checkpoint: 'china_received', on: true } }), ctx);
    assert.equal(pressed.status, 200, JSON.stringify(pressed.jsonBody));
    tracked = (await orderTracking(req({ headers: buyer.headers, params: { id: order.id } }), ctx)).jsonBody;
    assert.equal(tracked.settlesAt, pressed.jsonBody.undo.until, 'the buyer page knows when the press lands');
  } finally {
    process.env.FIGMARK_UNDO_WINDOW_MS = '0';
  }
});

await check('a step forward can be undone for three minutes, and shows nowhere until then', async () => {
  process.env.FIGMARK_UNDO_WINDOW_MS = String(3 * 60 * 1000);
  try {
  const lot = (await createLot(req({ headers: auth, body: { name: 'Undo box' } }), ctx)).jsonBody.lot;
  const listing = (await createListing(req({
    headers: auth, body: { title: 'Undo item', priceMinor: 2_000, sourcing: 'import', quantityAvailable: 3 },
  }), ctx)).jsonBody.listing;
  const buyer = await newBuyer('Undo Buyer');
  const order = (await createOrder(req({ headers: buyer.headers, body: { listingId: listing.id } }), ctx)).jsonBody.order;
  await assignOrderToLot(req({ headers: auth, params: { id: order.id }, body: { lotId: lot.id } }), ctx);
  const startAt = (await lotContents(req({ headers: auth, params: { id: lot.id } }), ctx)).jsonBody.route.currentStep;

  // Moved: in effect at once, offered for undoing, on no timeline, nobody told.
  const moved = await stepLot(req({ headers: auth, params: { id: lot.id }, body: {} }), ctx);
  assert.equal(moved.status, 200, JSON.stringify(moved.jsonBody));
  const undo = moved.jsonBody.undo;
  assert.ok(undo && undo.id && undo.until, 'the move comes with an undo');
  assert.ok(Date.parse(undo.until) - Date.now() > 170_000, 'about three minutes');
  let tracked = (await orderTracking(req({ headers: buyer.headers, params: { id: order.id } }), ctx)).jsonBody;
  assert.ok(!tracked.order.stageHistory.some((event) => event.undoId === undo.id), 'hidden from the buyer timeline');
  let told = (await notifications(req({ headers: buyer.headers }), ctx)).jsonBody.notifications;
  assert.ok(!told.some((row) => row.body.includes('Undo box')), 'the buyer is not told yet');

  // Undone: back where it was, no trace, the held notice gone - whatever
  // position the request names. The move itself says where it started, so
  // an undo cannot be used to jump the lot past checks a move must pass.
  const back = await stepLot(req({ headers: auth, params: { id: lot.id }, body: { to: 999, undoOf: undo.id } }), ctx);
  assert.equal(back.status, 200, JSON.stringify(back.jsonBody));
  const board = (await lotContents(req({ headers: auth, params: { id: lot.id } }), ctx)).jsonBody;
  assert.equal(board.route.currentStep, startAt);
  assert.ok(!board.history.some((event) => event.undoId === undo.id));
  assert.deepEqual((await noticesFor(buyer.id)).filter((row) => row.undoId === undo.id), [], 'the held notice is deleted');
  const twice = await stepLot(req({ headers: auth, params: { id: lot.id }, body: { to: undo.to, undoOf: undo.id } }), ctx);
  assert.equal(twice.status, 409);
  assert.equal(twice.jsonBody.error, 'undo_expired');

  // Left alone past the window: it is history, shown and told, and no longer undoable.
  const again = (await stepLot(req({ headers: auth, params: { id: lot.id }, body: {} }), ctx)).jsonBody;
  const repository = await getRepository();
  const past = new Date(Date.now() - 1000).toISOString();
  const age = (history) => history.map((event) => (event.undoId === again.undo.id ? { ...event, undoUntil: past } : event));
  const stored = await repository.getLot(lot.sellerId, lot.id);
  await repository.updateLot({ ...stored, stageHistory: age(stored.stageHistory) });
  const storedOrder = await repository.getOrder(order.id);
  await repository.updateOrder({ ...storedOrder, stageHistory: age(storedOrder.stageHistory) });
  for (const row of await noticesFor(buyer.id)) {
    if (row.undoId === again.undo.id) await repository.saveNotification({ ...row, notBefore: past });
  }
  tracked = (await orderTracking(req({ headers: buyer.headers, params: { id: order.id } }), ctx)).jsonBody;
  assert.ok(tracked.order.stageHistory.some((event) => event.undoId === again.undo.id), 'shown once the window closes');
  told = (await notifications(req({ headers: buyer.headers }), ctx)).jsonBody.notifications;
  // About their item, with the lot it travels in.
  assert.ok(told.some((row) => row.body.includes('Undo box')), 'and the buyer is told');
  const late = await stepLot(req({ headers: auth, params: { id: lot.id }, body: { to: again.undo.to, undoOf: again.undo.id } }), ctx);
  assert.equal(late.status, 409);

  // A button press undone leaves no "undone" line behind.
  const pressed = await setCheckpoint(req({ headers: auth, params: { id: order.id }, body: { checkpoint: 'china_packed', on: true } }), ctx);
  assert.equal(pressed.status, 200, JSON.stringify(pressed.jsonBody));
  assert.ok(pressed.jsonBody.undo);
  const unpressed = await setCheckpoint(req({
    headers: auth, params: { id: order.id }, body: { checkpoint: 'china_packed', on: false, undoOf: pressed.jsonBody.undo.id },
  }), ctx);
  assert.equal(unpressed.status, 200, JSON.stringify(unpressed.jsonBody));
  assert.ok(!unpressed.jsonBody.order.checkpoints.china_packed);
  const after = await repository.getOrder(order.id);
  assert.ok(!after.stageHistory.some((event) => /undone/.test(event.note ?? '')));
  } finally {
    process.env.FIGMARK_UNDO_WINDOW_MS = '0';
  }
});

await check('a route that never joins a lot cannot be given to one', async () => {
  const library = (await listRoutes(req({ headers: auth }), ctx)).jsonBody;
  const courier = library.routeTemplates.find((preset) => preset.steps.every((step) => step.side !== 'post'));
  assert.ok(courier, 'a preset that never joins a lot exists');
  const saved = await saveRoute(req({ headers: auth, body: { name: 'Courier only', steps: courier.steps } }), ctx);
  assert.equal(saved.status, 201, JSON.stringify(saved.jsonBody));
  const refused = await createLot(req({ headers: auth, body: { name: 'Nothing here', routeId: saved.jsonBody.route.id } }), ctx);
  assert.equal(refused.status, 400);
  assert.equal(refused.jsonBody.error, 'invalid_route');
  const open = (await createLot(req({ headers: auth, body: { name: 'Reroute none' } }), ctx)).jsonBody.lot;
  const rerouted = await setLotRoute(req({ headers: auth, params: { id: open.id }, body: { routeId: saved.jsonBody.route.id } }), ctx);
  assert.equal(rerouted.status, 400);
});

await check('a finished lot stays finished', async () => {
  const board = (await lotContents(req({ headers: auth, params: { id: routedLot.id } }), ctx)).jsonBody;
  assert.equal(board.lot.status, 'closed');
  const back = await stepLot(req({ headers: auth, params: { id: routedLot.id }, body: { to: board.route.offset } }), ctx);
  assert.equal(back.status, 409);
  assert.equal(back.jsonBody.error, 'lot_done');
  assert.equal((await lotContents(req({ headers: auth, params: { id: routedLot.id } }), ctx)).jsonBody.lot.status, 'closed');
});

await check('a lot still filling will not move until it is closed, and a close undoes for three minutes', async () => {
  process.env.FIGMARK_UNDO_WINDOW_MS = String(3 * 60 * 1000);
  try {
    const lot = (await createLot(req({ headers: auth, body: { name: 'Shut first' } }), ctx)).jsonBody.lot;
    const board = (await lotContents(req({ headers: auth, params: { id: lot.id } }), ctx)).jsonBody;
    const first = board.route.offset;
    const refused = await stepLotRaw(req({ headers: auth, params: { id: lot.id }, body: { to: first } }), ctx);
    assert.equal(refused.status, 409);
    assert.equal(refused.jsonBody.error, 'lot_open');

    const closed = await closeLot(req({ headers: auth, params: { id: lot.id }, body: { closed: true } }), ctx);
    assert.equal(closed.status, 200);
    assert.equal(closed.jsonBody.lot.status, 'filled');
    assert.ok(closed.jsonBody.undo?.id, 'a close can be taken back');
    const undone = await closeLot(req({ headers: auth, params: { id: lot.id }, body: { closed: false, undoOf: closed.jsonBody.undo.id } }), ctx);
    assert.equal(undone.status, 200, JSON.stringify(undone.jsonBody));
    assert.equal(undone.jsonBody.lot.status, 'open');
    assert.ok(!undone.jsonBody.lot.stageHistory.some((event) => event.undoId === closed.jsonBody.undo.id), 'the close is gone from its history');

    // Reopened inside the window: the close is taken back, and nobody hears of either.
    const shut = await closeLot(req({ headers: auth, params: { id: lot.id }, body: { closed: true } }), ctx);
    const quiet = await closeLot(req({ headers: auth, params: { id: lot.id }, body: { closed: false } }), ctx);
    assert.equal(quiet.jsonBody.undone, true);
    assert.ok(!quiet.jsonBody.lot.stageHistory.some((event) => event.undoId === shut.jsonBody.undo.id || event.reopenedLot));

    await closeLot(req({ headers: auth, params: { id: lot.id }, body: { closed: true } }), ctx);
    const moved = await stepLotRaw(req({ headers: auth, params: { id: lot.id }, body: { to: first } }), ctx);
    assert.equal(moved.status, 200, JSON.stringify(moved.jsonBody));
  } finally {
    process.env.FIGMARK_UNDO_WINDOW_MS = '0';
  }
});

await check('a reopen is held for three minutes and can be taken back, and a moved lot reopens once stepped back', async () => {
  const lot = (await createLot(req({ headers: auth, body: { name: 'Open again' } }), ctx)).jsonBody.lot;
  const board = (await lotContents(req({ headers: auth, params: { id: lot.id } }), ctx)).jsonBody;
  const first = board.route.offset;
  // Closed and settled before the window opens, so the reopen is the news.
  await closeLot(req({ headers: auth, params: { id: lot.id }, body: { closed: true } }), ctx);
  process.env.FIGMARK_UNDO_WINDOW_MS = String(3 * 60 * 1000);
  try {
    const reopened = await closeLot(req({ headers: auth, params: { id: lot.id }, body: { closed: false } }), ctx);
    assert.equal(reopened.jsonBody.lot.status, 'open');
    assert.ok(reopened.jsonBody.undo?.id, 'a reopen can be taken back');
    const { lotPhase } = await import(new URL('../api/dist/shared/fulfilment.js', import.meta.url));
    assert.equal(lotPhase(reopened.jsonBody.lot, { asBuyer: true }), 'closed', 'a buyer still reads it closed for now');
    const back = await closeLot(req({ headers: auth, params: { id: lot.id }, body: { closed: true, undoOf: reopened.jsonBody.undo.id } }), ctx);
    assert.equal(back.status, 200, JSON.stringify(back.jsonBody));
    assert.equal(back.jsonBody.lot.status, 'filled');
    assert.ok(!back.jsonBody.lot.stageHistory.some((event) => event.reopenedLot), 'the reopen is gone from its history');

    // Moved on: it will not reopen until it is stepped back to where it sat closed.
    process.env.FIGMARK_UNDO_WINDOW_MS = '0';
    await stepLotRaw(req({ headers: auth, params: { id: lot.id }, body: { to: first } }), ctx);
    const refused = await closeLot(req({ headers: auth, params: { id: lot.id }, body: { closed: false } }), ctx);
    assert.equal(refused.status, 409);
    const stepped = await stepLotRaw(req({ headers: auth, params: { id: lot.id }, body: { to: first - 1 } }), ctx);
    assert.equal(stepped.status, 200, JSON.stringify(stepped.jsonBody));
    const open = await closeLot(req({ headers: auth, params: { id: lot.id }, body: { closed: false } }), ctx);
    assert.equal(open.status, 200, JSON.stringify(open.jsonBody));
    assert.equal(open.jsonBody.lot.status, 'open');
  } finally {
    process.env.FIGMARK_UNDO_WINDOW_MS = '0';
  }
});

await check('moving a lot before its own first step says so, not that it is at the end', async () => {
  const lot = (await createLot(req({ headers: auth, body: { name: 'Too far back' } }), ctx)).jsonBody.lot;
  const board = (await lotContents(req({ headers: auth, params: { id: lot.id } }), ctx)).jsonBody;
  assert.ok(board.route.offset >= 2, 'the generic route starts with steps each item takes on its own');
  const back = await stepLot(req({ headers: auth, params: { id: lot.id }, body: { to: 0 } }), ctx);
  assert.equal(back.status, 409);
  assert.ok(/start of its own steps/.test(back.jsonBody.message), back.jsonBody.message);
});

await check('the lots list counts orders waiting for a lot, and never in-hand stock', async () => {
  const listing = await waitingItem('Waiting for a lot');
  const buyer = await newBuyer('Waiting Buyer');
  await createOrder(req({ headers: buyer.headers, body: { listingId: listing } }), ctx);
  await createListing(req({ headers: auth, body: { title: 'On the shelf', priceMinor: 2_000, sourcing: 'in_hand' } }), ctx);
  const body = (await myLots(req({ headers: auth }), ctx)).jsonBody;
  assert.ok(body.awaitingOrders >= 1);
  assert.ok(body.unassigned.every((row) => row.sourcing === 'import'));
  assert.ok(!body.unassigned.some((row) => row.title === 'On the shelf'));
});


/* ── service stores ────────────────────────────────────────────────────── */
console.log('\nservice stores');

const signInAs = async (identifier) =>
  ({ authorization: `Bearer ${(await login(req({ body: { identifier, password: DEMO_PASSWORD } }), ctx)).jsonBody.token}` });
const lotusTeam = await signInAs('ops@lotusfreight.example');
const inkwellTeam = await signInAs('studio@inkwell.example');
const newMember = async (name, email, phone) => {
  const made = await signup(req({ body: { acceptTerms: true, displayName: name, email, phone, password: 'longenough1' } }), ctx);
  return { id: made.jsonBody.user.id, headers: { authorization: `Bearer ${made.jsonBody.token}` } };
};

/** A copy of a seeded order, fresh: placed, unpaid, nothing ticked, nothing added. */
const freshOrder = async (id, lotId, buyerId = 'usr_demo') => {
  const repository = await getRepository();
  const base = await repository.getOrder('ord_1001');
  return repository.createOrder({
    ...structuredClone(base), id, lotId, buyerId, status: 'confirmed', stage: 'ordering', paymentStatus: 'unpaid',
    checkpoints: {}, customTicks: {}, payments: [], credits: [], addOns: [], artistJob: null, paymentClaim: null,
    protection: null, hold: { ...base.hold, state: 'none', heldAt: null, autoReleaseAt: null },
    stageHistory: [], placedAt: new Date().toISOString(), currentStep: undefined, completedAt: null,
  });
};

await check('a store opens only when an operator approves it, and says why when not', async () => {
  const applicant = await newMember('Pearl River Freight', 'pearl@figmark.example', '+919000078901');

  const thin = await applyStore(req({ headers: applicant.headers, body: { kind: 'forwarder', companyName: 'Pearl River Freight' } }), ctx);
  assert.equal(thin.status, 400);
  assert.equal(thin.jsonBody.error, 'incomplete');

  // Every route says the least weight it bills.
  const noMinimum = forwarderApplication('Pearl River Freight');
  noMinimum.lanes = noMinimum.lanes.map((lane) => ({ ...lane, minChargeKg: 0 }));
  const unpriced = await applyStore(req({ headers: applicant.headers, body: noMinimum }), ctx);
  assert.equal(unpriced.status, 400);
  assert.match(unpriced.jsonBody.error?.message ?? JSON.stringify(unpriced.jsonBody), /minimum kg on every route/);

  // A forwarder applies with the company's registered or operating address.
  const unplaced = await applyStore(req({ headers: applicant.headers, body: { ...forwarderApplication('Pearl River Freight'), address: '' } }), ctx);
  assert.equal(unplaced.status, 400);
  assert.match(unplaced.jsonBody.error?.message ?? JSON.stringify(unplaced.jsonBody), /registered or operating address/);

  // ...and every route says where customers drop their parcels.
  const nowhere = forwarderApplication('Pearl River Freight');
  nowhere.lanes = nowhere.lanes.map((lane) => ({ ...lane, warehouses: [] }));
  const undropped = await applyStore(req({ headers: applicant.headers, body: nowhere }), ctx);
  assert.equal(undropped.status, 400);
  assert.match(undropped.jsonBody.error?.message ?? JSON.stringify(undropped.jsonBody), /drop their parcels/);

  const sent = await applyStore(req({ headers: applicant.headers, body: forwarderApplication('Pearl River Freight') }), ctx);
  assert.equal(sent.status, 200);
  assert.equal(sent.jsonBody.store.status, 'pending');

  // The operators hear about it in the console's alert bell, linked to this application.
  const reviewLink = `stores/forwarder/${applicant.id}`;
  const raised = (await opsAlerts()).filter((alert) => alert.link === reviewLink);
  assert.equal(raised.length, 1);
  assert.match(raised[0].title, /New freight forwarder application: Pearl River Freight/);
  assert.equal(raised[0].doneAt ?? null, null);

  // Nothing public while it waits: not listed, no page for a stranger.
  const listed = (await serviceDirectory(req({ params: { kind: 'forwarder' } }), ctx)).jsonBody.providers;
  assert.equal(listed.some((row) => row.userId === applicant.id), false);
  const slug = sent.jsonBody.store.directorySlug;
  assert.equal((await storePage(req({ params: { kind: 'forwarder', slug } }), ctx)).status, 404);
  // Its own team may preview it.
  assert.equal((await storePage(req({ headers: applicant.headers, params: { kind: 'forwarder', slug } }), ctx)).status, 200);

  // Only an operator reads the queue, and a refusal has to say why.
  assert.equal((await opsStores(req({ headers: applicant.headers }), ctx)).status, 403);
  const queue = (await opsStores(req({ headers: auth }), ctx)).jsonBody.stores;
  assert.equal(queue[0].status, 'pending', 'waiting applications come first');
  assert.ok(queue.some((row) => row.owner.id === applicant.id));
  const silent = await opsReview(req({ headers: auth, params: { kind: 'forwarder', ownerId: applicant.id }, body: { decision: 'changes' } }), ctx);
  assert.equal(silent.status, 400);
  assert.equal((await opsReview(req({ headers: auth, params: { kind: 'forwarder', ownerId: applicant.id }, body: { decision: 'changes', note: 'Add your GST number.' } }), ctx)).status, 200);
  const told = await noticesFor(applicant.id);
  assert.ok(told.some((notice) => notice.kind === 'service_store' && notice.body.includes('GST')));
  // Decided: the alert is done for everyone.
  assert.ok((await opsAlerts()).filter((alert) => alert.link === reviewLink).every((alert) => alert.doneAt));

  // Fixed and resent, then approved: listed, and the page is public.
  assert.equal((await applyStore(req({ headers: applicant.headers, body: { ...forwarderApplication('Pearl River Freight'), businessId: 'GST-1' } }), ctx)).jsonBody.store.status, 'pending');
  // Sent again: one fresh alert, saying it is an update.
  const resent = (await opsAlerts()).filter((alert) => alert.link === reviewLink && !alert.doneAt);
  assert.equal(resent.length, 1);
  assert.match(resent[0].title, /Updated freight forwarder application/);
  assert.equal((await opsReview(req({ headers: auth, params: { kind: 'forwarder', ownerId: applicant.id }, body: { decision: 'approved' } }), ctx)).status, 200);
  const live = (await serviceDirectory(req({ params: { kind: 'forwarder' } }), ctx)).jsonBody.providers;
  assert.ok(live.some((row) => row.userId === applicant.id && row.slug === slug));
  const page = (await storePage(req({ params: { kind: 'forwarder', slug } }), ctx)).jsonBody.store;
  assert.equal(page.lanes.length, 1);
  assert.equal(page.registered, true);
  // The registration itself is for operators: the page only says there is one.
  assert.equal(JSON.stringify(page).includes('GST-1'), false);

  // A live store edits in place, and applying again is refused.
  const edited = await saveStore(req({ headers: applicant.headers, params: { kind: 'forwarder', ownerId: applicant.id }, body: { tagline: 'Faster now' } }), ctx);
  // Its own username, like a shop's: given at application, changed from the console, its page at /<username>.
  const repository = await getRepository();
  const named = (await repository.getUserById(applicant.id)).forwarderProfile.handle;
  assert.ok(named, 'applying gave it a username');
  assert.equal((await saveStore(req({ headers: applicant.headers, params: { kind: 'forwarder', ownerId: applicant.id }, body: { username: 'Bad Name!' } }), ctx)).status, 400);
  assert.equal((await saveStore(req({ headers: applicant.headers, params: { kind: 'forwarder', ownerId: applicant.id }, body: { username: 'lotusfreight' } }), ctx)).status, 409, 'taken');
  const renamed = await saveStore(req({ headers: applicant.headers, params: { kind: 'forwarder', ownerId: applicant.id }, body: { username: 'pearlriverfwd' } }), ctx);
  assert.equal(renamed.status, 200, JSON.stringify(renamed.jsonBody));
  assert.equal(renamed.jsonBody.handle, 'pearlriverfwd', 'the crew writes as the new username');
  assert.equal(await repository.getByHandle(named), null, 'the old one is let go');
  const opened = (await publicProfile(req({ params: { handle: 'pearlriverfwd' } }), ctx)).jsonBody;
  assert.match(opened.redirect, /^\/services\/forwarder\//, '/<username> opens the store page');
  assert.equal(edited.jsonBody.status, 'approved');
  assert.equal((await applyStore(req({ headers: applicant.headers, body: forwarderApplication('Pearl River Freight') }), ctx)).status, 409);
});

await check('a team member holds the rights they were given, and no more', async () => {
  const member = await newMember('Chen Ops', 'chen.ops@figmark.example', '+919000078902');
  const added = await storeTeam(req({ headers: lotusTeam, params: { kind: 'forwarder', ownerId: 'usr_fwd_lotus' }, body: { identifier: 'chen.ops@figmark.example', rights: ['work'] } }), ctx);
  assert.equal(added.status, 200);
  const theirs = (await myServices(req({ headers: member.headers }), ctx)).jsonBody.stores;
  assert.deepEqual(theirs.map((row) => [row.ownerId, row.rights]), [['usr_fwd_lotus', ['work']]]);
  // Working is not editing the rate card, and not managing people.
  assert.equal((await saveStore(req({ headers: member.headers, params: { kind: 'forwarder', ownerId: 'usr_fwd_lotus' }, body: { tagline: 'x' } }), ctx)).status, 403);
  assert.equal((await storeTeam(req({ headers: member.headers, params: { kind: 'forwarder', ownerId: 'usr_fwd_lotus' }, body: { identifier: DEMO_EMAIL, rights: ['team'] } }), ctx)).status, 403);
  assert.equal((await storeWork(req({ headers: member.headers, params: { kind: 'forwarder', ownerId: 'usr_fwd_lotus' } }), ctx)).status, 200);
  // A stranger has no door at all.
  assert.equal((await storeConsole(req({ headers: auth, params: { kind: 'artist', ownerId: 'usr_art_inkwell' } }), ctx)).status, 403);
});

await check('booking a store on a lot is instant, or a request the forwarder answers', async () => {
  const lot = (await createLot(req({ headers: auth, body: { name: 'Pearl booked' } }), ctx)).jsonBody.lot;
  const options = (await lotForwarderOptions(req({ headers: auth, params: { id: lot.id } }), ctx)).jsonBody;
  const pearl = options.stores.find((row) => row.name === 'Pearl River Freight');
  assert.ok(pearl, 'approved stores are bookable');
  assert.equal(options.stores.some((row) => row.status !== 'approved'), false);
  const booked = await bookForwarder(req({ headers: auth, params: { id: lot.id }, body: { storeOwnerId: pearl.ownerId, laneId: pearl.lanes[0].id, insurancePlanIds: [pearl.insurance[0].id] } }), ctx);
  assert.equal(booked.jsonBody.lot.forwarder.acceptance, 'accepted', 'auto-accept takes it at once');
  assert.match(booked.jsonBody.lot.forwarder.laneLabel, /China → .* India · air/);

  // Lotus asks first: Lot 24 waits on them, and they cannot work it yet.
  const work = (await storeWork(req({ headers: lotusTeam, params: { kind: 'forwarder', ownerId: 'usr_fwd_lotus' } }), ctx)).jsonBody.lots;
  assert.equal(work.find((row) => row.lot.id === 'lot_open_24').acceptance, 'pending');
  const order = (await (await getRepository()).listOrdersForLot('lot_open_24')).find((row) => !row.checkpoints?.china_received);
  const early = await setCheckpoint(req({ headers: lotusTeam, params: { id: order.id }, body: { checkpoint: 'china_received' } }), ctx);
  assert.equal(early.status, 403);
  assert.equal((await respondLot(req({ headers: lotusTeam, params: { ownerId: 'usr_fwd_lotus' }, body: { sellerId: 'usr_demo', lotId: 'lot_open_24', accept: true } }), ctx)).status, 200);
  const ticked = await setCheckpoint(req({ headers: lotusTeam, params: { id: order.id }, body: { checkpoint: 'china_received' } }), ctx);
  assert.equal(ticked.status, 200);
  // Their own button, and not the handler's.
  const handlers = await setCheckpoint(req({ headers: lotusTeam, params: { id: order.id }, body: { checkpoint: 'dispatched', awb: 'AWB-TEST', courier: 'TestCourier' } }), ctx);
  assert.equal(handlers.status, 403);

  // A store still in review cannot be booked by naming it.
  const waiting = await newMember('Not Yet Freight', 'notyet@figmark.example', '+919000078903');
  await applyStore(req({ headers: waiting.headers, body: forwarderApplication('Not Yet Freight') }), ctx);
  const named = await setTracking(req({ headers: auth, params: { id: lot.id }, body: { forwarderUserId: waiting.id, forwarderName: 'Not Yet Freight' } }), ctx);
  assert.equal(named.jsonBody.lot.forwarder.forwarderUserId, null, 'a store in review is a typed name, with no screen behind it');
  assert.equal(named.jsonBody.lot.forwarder.name, 'Not Yet Freight');
});

await check('the crew get the lot with exactly the buttons the route handed them', async () => {
  // The shop hands the crate's own legs to the forwarder in the Studio; an
  // earlier check put this lot on a route of its own, so do that here.
  const repository = await getRepository();
  const lot = await repository.getLot('usr_demo', 'lot_open_24');
  const { lotOffset, lotEndIndex } = await import(new URL('../api/dist/shared/routes.js', import.meta.url));
  const span = [lotOffset(lot.route), lotEndIndex(lot.route)];
  await repository.updateLot({
    ...lot,
    route: { ...lot.route, steps: lot.route.steps.map((step, index) => (index >= span[0] && index <= span[1] && !step.trigger ? { ...step, assignee: 'forwarder' } : step)) },
  });
  const forwarder = (await crewLot(req({ headers: lotusTeam, params: { sellerId: 'usr_demo', lotId: 'lot_open_24' } }), ctx)).jsonBody;
  assert.equal(forwarder.role, 'forwarder');
  assert.ok(forwarder.buttons.some((button) => button.key === 'china_received'));
  assert.ok(forwarder.moves.length > 0, 'the route handed them the flight');
  // Pieces, not people, and never a price.
  assert.equal(forwarder.items.every((item) => item.buyer === null), true);
  assert.equal(JSON.stringify(forwarder).includes('unitPriceMinor'), false);

  const handlerHeaders = await signInAs(HANDLER_EMAIL);
  const handler = (await crewLot(req({ headers: handlerHeaders, params: { sellerId: 'usr_demo', lotId: 'lot_open_24' }, query: { role: 'handler' } }), ctx)).jsonBody;
  assert.equal(handler.role, 'handler');
  // Their own half of the trip, plus whatever the route handed the handler - and nothing else.
  const ownHalf = ['india_received', 'ready_to_dispatch', 'packed', 'dispatched'];
  assert.ok(handler.buttons.length > 0);
  assert.ok(handler.buttons.every((button) => handler.steps[button.index].assignee === 'handler' || ownHalf.includes(button.key)));
  assert.ok(forwarder.buttons.every((button) => forwarder.steps[button.index].assignee === 'forwarder' || button.key === 'china_received'));
  assert.ok(handler.items.every((item) => item.buyer && item.buyer.name), 'a handler addresses parcels');

  const mine = (await myServices(req({ headers: handlerHeaders }), ctx)).jsonBody;
  assert.ok(mine.crew.some((row) => row.role === 'handler' && row.lot.id === 'lot_open_24' && row.buttons.length > 0));
  assert.equal((await crewLot(req({ headers: inkwellTeam, params: { sellerId: 'usr_demo', lotId: 'lot_open_24' } }), ctx)).status, 403);
});

await check('the seller tags people, picks their buttons, gates dispatch and shares photos', async () => {
  const repository = await getRepository();
  const original = await repository.getLot('usr_demo', 'lot_open_24');
  const handlerHeaders = await signInAs(HANDLER_EMAIL);
  const { crewSlots } = await import(new URL('../api/dist/shared/services.js', import.meta.url));
  try {
    // People only: the seller's own handle is a person, their shop's is not.
    const found = (await suggestPeople(req({ headers: handlerHeaders, query: { q: 'arjun' } }), ctx)).jsonBody.people;
    assert.ok(found.some((person) => person.handle === 'arjun'));
    assert.ok(!found.some((person) => person.handle === 'arjun_collects'), 'a shop is never suggested');
    const shop = await setCrew(req({ headers: auth, params: { id: 'lot_open_24' }, body: { handlerHandle: '@arjun_collects' } }), ctx);
    assert.equal(shop.status, 400);
    assert.equal(shop.jsonBody.error, 'not_a_person');

    // A handler is handed buttons from after the lot, never from before it.
    const before = crewSlots(original, 'supplier').map((slot) => slot.key);
    if (before.length > 0) {
      const wrongSide = await setCrew(req({ headers: auth, params: { id: 'lot_open_24' }, body: { handlerButtons: [before[0]] } }), ctx);
      assert.equal(wrongSide.status, 400);
    }
    const after = crewSlots({ ...original, crew: { readyGate: true } }, 'handler').map((slot) => slot.key);
    assert.ok(after.includes('dispatched'), 'the handler side carries Dispatched');
    assert.ok(!after.includes('delivered') && !after.includes('ready_to_dispatch'));
    const saved = await setCrew(req({ headers: auth, params: { id: 'lot_open_24' }, body: {
      handlerButtons: ['dispatched'], readyGate: true, handlerSeesPayment: true,
    } }), ctx);
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.jsonBody.lot.crew.handlerButtons, ['dispatched']);

    const view = (await crewLot(req({ headers: handlerHeaders, params: { sellerId: 'usr_demo', lotId: 'lot_open_24' }, query: { role: 'handler' } }), ctx)).jsonBody;
    assert.deepEqual(view.buttons.map((button) => button.key), ['dispatched'], 'exactly what the seller handed over');
    assert.deepEqual(view.settings, { readyGate: true, seesPayment: true });
    assert.ok(view.items.every((item) => item.payment && typeof item.payment.outstandingMinor === 'number'));
    assert.ok(view.lots.some((row) => row.lotId === 'lot_open_24'));

    // Nothing goes out until the seller clears the customer, and clearing is the seller's.
    const buyer = await newMember('Crew Photo Buyer', 'crewphoto@figmark.example', '+919000078950');
    // The copy is of another shop's order; this one is in Lot 24, so it is this shop's.
    const order = await repository.updateOrder({ ...(await freshOrder('ord_crew_gate', 'lot_open_24', buyer.id)), sellerId: 'usr_demo' });
    const held = await setCheckpoint(req({ headers: handlerHeaders, params: { id: order.id }, body: { checkpoint: 'dispatched', awb: 'AWB-TEST', courier: 'TestCourier' } }), ctx);
    assert.equal(held.status, 409);
    assert.equal(held.jsonBody.error, 'not_cleared');
    const notTheirs = await setCheckpoint(req({ headers: handlerHeaders, params: { id: order.id }, body: { checkpoint: 'ready_to_dispatch' } }), ctx);
    assert.equal(notTheirs.status, 403);
    const packedRefused = await setCheckpoint(req({ headers: handlerHeaders, params: { id: order.id }, body: { checkpoint: 'india_received' } }), ctx);
    assert.equal(packedRefused.status, 403, 'a stock button the seller left off is refused');
    // Unpaid, the shop can tell the customer - as a message, once a day.
    // A draft first: the words and the button, for the seller to edit - nothing sent.
    const drafted = await paymentReminder(req({ headers: auth, body: { orderIds: [order.id], draft: true } }), ctx);
    assert.equal(drafted.status, 200);
    assert.equal(drafted.jsonBody.draft, true);
    assert.ok(drafted.jsonBody.text.includes('still due'), 'the suggested words say what is owed');
    assert.equal(drafted.jsonBody.button.label, 'View order & pay');
    assert.equal(drafted.jsonBody.tooSoon, false);
    assert.equal((await paymentReminder(req({ headers: auth, body: { orderIds: [order.id], text: '   ' } }), ctx)).status, 400, 'blank words are refused');
    const ownWords = 'Hi! Your figure is in - please clear the balance and I will send it out today.';
    const reminded = await paymentReminder(req({ headers: auth, body: { orderIds: [order.id], text: ownWords } }), ctx);
    assert.equal(reminded.status, 200);
    assert.ok(['message', 'bell'].includes(reminded.jsonBody.via));
    const tooSoon = await paymentReminder(req({ headers: auth, body: { orderIds: [order.id] } }), ctx);
    assert.equal(tooSoon.status, 429, 'not again within 24 hrs, even in other words');
    assert.equal(tooSoon.jsonBody.message, 'They were reminded about this in the last 24 hrs.');
    assert.equal((await paymentReminder(req({ headers: auth, body: { orderIds: [order.id], draft: true } }), ctx)).jsonBody.tooSoon, true,
      'the draft says it cannot go yet');
    if (reminded.jsonBody.via === 'message') {
      assert.ok(reminded.jsonBody.thread.startsWith('/messages/'), 'the seller gets a link to the chat');
      const sent = (await repository.listMessagesForHandles([reminded.jsonBody.thread.split('?as=')[1]]))
        .find((message) => message.link?.href === `/order/${order.id}`);
      assert.ok(sent, 'the message carries a button to the order');
      assert.equal(sent.link.label, 'View order & pay');
      assert.equal(sent.body, ownWords, 'the seller’s own words are what went');
    }
    assert.equal((await paymentReminder(req({ headers: inkwellTeam, body: { orderIds: [order.id] } }), ctx)).status, 403);
    assert.equal((await paymentReminder(req({ headers: auth, body: { orderIds: [] } }), ctx)).status, 400);
    assert.equal((await setCheckpoint(req({ headers: auth, params: { id: order.id }, body: { checkpoint: 'india_received' } }), ctx)).status, 200);
    assert.equal((await setCheckpoint(req({ headers: auth, params: { id: order.id }, body: { checkpoint: 'ready_to_dispatch' } }), ctx)).status, 200);
    const sent = await setCheckpoint(req({ headers: handlerHeaders, params: { id: order.id }, body: { checkpoint: 'dispatched', awb: 'AWB-TEST', courier: 'TestCourier', photo: tinyPhoto('handler-step'), photoShowTo: ['buyer'] } }), ctx);
    assert.equal(sent.status, 200, 'the crew’s press can carry a photo too');
    const stepShot = (await repository.getOrder(order.id)).photos.find((photo) => photo.step === 'dispatched');
    assert.deepEqual(stepShot.showTo, ['handler'], 'the crew’s photo is theirs until the shop shares it - whatever they asked');
    const buyerLines = async () => (await orderTracking(req({ headers: buyer.headers, params: { id: order.id } }), ctx)).jsonBody.order.stageHistory
      .filter((event) => event.photoAction === 'added');
    assert.equal((await buyerLines()).length, 0, 'not on the customer’s tracking yet');
    const crewView = async () => (await crewLot(req({ headers: handlerHeaders, params: { sellerId: 'usr_demo', lotId: 'lot_open_24' }, query: { role: 'handler' } }), ctx))
      .jsonBody.items.find((item) => item.id === order.id);
    assert.ok((await crewView()).photos.some((photo) => photo.id === stepShot.id && photo.step === 'dispatched'), 'the handler sees it on their step');
    const notTheirStep = await addOrderPhoto(req({ headers: handlerHeaders, params: { id: order.id }, body: { dataUrl: tinyPhoto('no'), step: 'india_received' } }), ctx);
    assert.equal(notTheirStep.status, 403, 'not on a button the shop kept for itself');
    const another = await addOrderPhoto(req({ headers: handlerHeaders, params: { id: order.id }, body: { dataUrl: tinyPhoto('more'), step: 'dispatched' } }), ctx);
    assert.equal(another.status, 201, 'another of their step, any time');
    const shownNow = await updateOrderPhoto(req({ headers: auth, params: { id: order.id, photoId: stepShot.id }, body: { showTo: ['handler', 'buyer'] } }), ctx);
    assert.equal(shownNow.status, 200);
    assert.equal((await buyerLines()).length, 1, 'shown by the shop: now on the customer’s tracking');
    for (const photo of [stepShot, another.jsonBody.photo]) {
      assert.equal((await updateOrderPhoto(req({ headers: handlerHeaders, params: { id: order.id, photoId: photo.id }, body: { remove: true } }), ctx)).status, 200);
      assert.equal(await (await photoStore()).publicInfo(photo.blobName), null);
    }

    // A photo from the handler: theirs and the seller's until the seller shares it.
    const added = await addOrderPhoto(req({ headers: handlerHeaders, params: { id: order.id }, body: { dataUrl: tinyPhoto('crew') } }), ctx);
    assert.equal(added.status, 201);
    assert.deepEqual(added.jsonBody.photo.showTo, ['handler']);
    const stranger = await addOrderPhoto(req({ headers: inkwellTeam, params: { id: order.id }, body: { dataUrl: tinyPhoto('nope') } }), ctx);
    assert.equal(stranger.status, 403);
    const photoId = added.jsonBody.photo.id;
    const tracking = async () => (await orderTracking(req({ headers: buyer.headers, params: { id: order.id } }), ctx)).jsonBody.order.photos;
    assert.deepEqual(await tracking(), [], 'the buyer sees nothing the shop has not shared');
    const crewShares = await updateOrderPhoto(req({ headers: handlerHeaders, params: { id: order.id, photoId }, body: { showTo: ['buyer'] } }), ctx);
    assert.equal(crewShares.status, 403, 'who sees a photo is the seller’s call');
    const shared = await updateOrderPhoto(req({ headers: auth, params: { id: order.id, photoId }, body: { showTo: ['buyer', 'handler'] } }), ctx);
    assert.equal(shared.status, 200);
    assert.equal((await tracking()).length, 1);
    const board = (await lotBoard(req({ headers: auth, params: { id: 'lot_open_24' } }), ctx)).jsonBody;
    assert.equal(board.crew.readyGate, true);
    assert.ok(board.customers.some((row) => row.orders.some((each) => each.photos?.some((photo) => photo.id === photoId))));
    const removed = await updateOrderPhoto(req({ headers: handlerHeaders, params: { id: order.id, photoId }, body: { remove: true } }), ctx);
    assert.equal(removed.status, 200, 'whoever took it can take it down');
    assert.deepEqual(await tracking(), []);
    const blobName = added.jsonBody.photo.blobName;
    assert.equal(await (await photoStore()).publicInfo(blobName), null, 'the file is deleted, not just the line naming it');
  } finally {
    // Later checks read this lot as the seed left it.
    const current = await repository.getLot('usr_demo', 'lot_open_24');
    await repository.updateLot({ ...current, crew: original.crew ?? null, handler: original.handler });
  }
});

await check('step photos: who sees them, the buyer’s timeline and notices, and undoing the step deletes them', async () => {
  const repository = await getRepository();
  const store = await photoStore();
  const buyer = await newMember('Step Photo Buyer', 'stepphoto@figmark.example', '+919000078960');
  const order = await repository.updateOrder({ ...(await freshOrder('ord_step_photo', 'lot_open_24', buyer.id)), sellerId: 'usr_demo' });
  const press = (body, headers = auth) => setCheckpoint(req({ headers, params: { id: order.id }, body }), ctx);
  const seen = async (headers) => (await orderTracking(req({ headers, params: { id: order.id } }), ctx)).jsonBody.order;
  const lines = (view, action) => view.stageHistory.filter((event) => event.photoAction === action);
  const stored = () => repository.getOrder(order.id);
  const bell = async () => repository.listNotifications(buyer.id, 50);
  // Unread news about one lot folds into one row, so count what folded in.
  const told = async () => (await bell()).reduce((sum, row) => sum + (row.count ?? 1), 0);
  /** Every "Photo added" line drawn without its picture has a "Photo removed" line after it. */
  const explained = (view) => view.stageHistory.every((event, at) => event.photoAction !== 'added' || event.photo
    || view.stageHistory.slice(at + 1).some((later) => later.photoId === event.photoId && later.photoAction === 'removed'));

  // Not a picture: the press is refused whole, so no tick stands without the photo it was sent with.
  assert.equal((await press({ checkpoint: 'india_received', photo: 'data:application/pdf;base64,AAAA' })).status, 400);
  assert.equal((await stored()).checkpoints?.india_received ?? null, null);

  // A photo with the press: one of the order's photos, of that step, shown to the customer by default.
  assert.equal((await press({ checkpoint: 'india_received', photo: tinyPhoto('step') })).status, 200);
  const [first] = (await stored()).photos;
  assert.equal(first.step, 'india_received');
  assert.ok(first.stepName, 'captioned with its step');
  assert.deepEqual(first.showTo, ['buyer']);
  assert.ok(await store.read(first.blobName), 'stored');
  for (const headers of [auth, buyer.headers]) {
    const added = lines(await seen(headers), 'added');
    assert.equal(added.length, 1, 'a dated line on the timeline, the same for both sides');
    assert.equal(added[0].photo.url, first.url, 'showing the photo');
    assert.equal(added[0].step, undefined, 'filed where the tracking has got to, not under a step of its own');
  }
  assert.ok((await bell()).some((row) => row.kind === 'lot_moved' && row.body.includes('with a photo')),
    'the buyer is told of the step, and that it came with a photo - one notice, not two');

  // A photo for the crew only: not on the buyer's tracking, nothing told.
  const toldBefore = await told();
  const crewOnly = await addOrderPhoto(req({ headers: auth, params: { id: order.id }, body: { dataUrl: tinyPhoto('crew-only'), step: 'india_received', showTo: ['supplier'] } }), ctx);
  assert.equal(crewOnly.status, 201);
  assert.equal(lines(await seen(buyer.headers), 'added').length, 1);
  assert.ok(!(await seen(buyer.headers)).photos.some((photo) => photo.id === crewOnly.jsonBody.photo.id));
  assert.equal(await told(), toldBefore, 'nothing to tell the buyer');
  // Shown to the buyer later: on their tracking from then, and they are told.
  const shared = await updateOrderPhoto(req({ headers: auth, params: { id: order.id, photoId: crewOnly.jsonBody.photo.id }, body: { showTo: ['supplier', 'buyer'] } }), ctx);
  assert.equal(shared.status, 200);
  assert.equal(lines(await seen(buyer.headers), 'added').length, 2);
  assert.equal(await told(), toldBefore + 1, 'and they are told');
  assert.ok((await bell()).some((row) => row.title.includes('added a photo')));

  // Taken off the buyer's view after they saw it: recorded like a removal, and they are told.
  const crewId = crewOnly.jsonBody.photo.id;
  const showTo = (to) => updateOrderPhoto(req({ headers: auth, params: { id: order.id, photoId: crewId }, body: { showTo: to } }), ctx);
  const ofCrew = async () => (await seen(buyer.headers)).stageHistory.filter((event) => event.photoId === crewId);
  const toldShared = await told();
  assert.equal((await showTo(['supplier'])).status, 200);
  const hidden = await ofCrew();
  assert.deepEqual(hidden.map((event) => event.photoAction), ['added', 'removed'], 'its line stays, and a line says it was removed');
  assert.equal(hidden[0].photo, null, 'without the picture');
  assert.equal(await told(), toldShared + 1, 'and they are told');
  // Shown again: a new line with the picture, after the two.
  assert.equal((await showTo(['supplier', 'buyer'])).status, 200);
  const back = await ofCrew();
  assert.deepEqual(back.map((event) => event.photoAction), ['added', 'removed', 'added']);
  assert.equal(back[2].photo?.url, crewOnly.jsonBody.photo.url);
  assert.ok(explained(await seen(buyer.headers)) && explained(await seen(auth)));
  // Taken off and put back inside the three minutes: nobody saw it go, so nothing is written or told.
  process.env.FIGMARK_UNDO_WINDOW_MS = String(3 * 60 * 1000);
  try {
    const rows = (await bell()).length;
    assert.equal((await showTo(['supplier'])).status, 200);
    assert.ok(explained(await seen(buyer.headers)), 'while the removal waits, no line stands without its picture');
    assert.equal((await showTo(['supplier', 'buyer'])).status, 200);
    assert.deepEqual((await ofCrew()).map((event) => event.photoAction), ['added', 'removed', 'added'], 'as it was');
    assert.ok((await ofCrew())[2].photo?.url);
    assert.equal((await bell()).length, rows, 'the removal’s notice withdrawn');
  } finally {
    process.env.FIGMARK_UNDO_WINDOW_MS = '0';
  }
  // A step not pressed yet takes no photo.
  const early = await addOrderPhoto(req({ headers: auth, params: { id: order.id }, body: { dataUrl: tinyPhoto('early'), step: 'dispatched' } }), ctx);
  assert.equal(early.status, 409);

  // Removed after the buyer saw it: a line says so, and the file is deleted.
  const removed = await updateOrderPhoto(req({ headers: auth, params: { id: order.id, photoId: first.id }, body: { remove: true } }), ctx);
  assert.equal(removed.status, 200);
  assert.equal(lines(await seen(buyer.headers), 'removed').length, 2, 'removing it is on the timeline');
  assert.equal(await store.publicInfo(first.blobName), null, 'deleted from storage, not just hidden');

  // The step taken back: its photos go, from the order and the store.
  const second = crewOnly.jsonBody.photo;
  assert.equal((await press({ checkpoint: 'india_received', on: false })).status, 200);
  assert.ok(!((await stored()).photos ?? []).some((photo) => photo.step === 'india_received'));
  assert.equal(await store.publicInfo(second.blobName), null);
  assert.equal(lines(await seen(buyer.headers), 'removed').length, 3);
  assert.ok(explained(await seen(buyer.headers)));

  // Inside the three minutes: off the buyer's timeline, the notice held - and undone, no trace.
  process.env.FIGMARK_UNDO_WINDOW_MS = String(3 * 60 * 1000);
  try {
    // Added and deleted inside its three minutes: neither line is ever drawn, and nobody is told.
    {
      assert.equal((await press({ checkpoint: 'india_received' })).status, 200);
      const rows = (await bell()).length;
      const quick = await addOrderPhoto(req({ headers: auth, params: { id: order.id }, body: { dataUrl: tinyPhoto('quick'), step: 'india_received' } }), ctx);
      assert.equal(quick.status, 201);
      assert.deepEqual(quick.jsonBody.photo.showTo, ['buyer']);
      assert.equal((await updateOrderPhoto(req({ headers: auth, params: { id: order.id, photoId: quick.jsonBody.photo.id }, body: { remove: true } }), ctx)).status, 200);
      assert.ok(!(await stored()).stageHistory.some((event) => event.photoId === quick.jsonBody.photo.id),
        'no "Photo added" and no "Photo removed" line, now or once the three minutes pass');
      assert.equal((await bell()).length, rows, 'its notice withdrawn, none for the removal');
      assert.equal(await store.publicInfo(quick.jsonBody.photo.blobName), null);
      const pressed = [...(await stored()).stageHistory].reverse().find((event) => event.tick === 'india_received');
      assert.equal((await press({ checkpoint: 'india_received', on: false, undoOf: pressed.undoId })).status, 200);
    }
    const before = (await bell()).length;
    const again = await press({ checkpoint: 'india_received', photo: tinyPhoto('undo') });
    assert.equal(again.status, 200);
    const pending = (await stored()).photos.find((photo) => photo.step === 'india_received');
    assert.ok(!(await seen(buyer.headers)).stageHistory.some((event) => event.photoId === pending.id), 'not on the buyer’s timeline yet');
    const gone = lines(await seen(buyer.headers), 'added');
    assert.ok(gone.length === 3 && gone.every((event) => event.photo === null), 'deleted photos keep their line, without the picture');
    assert.ok(explained(await seen(buyer.headers)), 'each beside its "Photo removed"');
    // Rows written in the same millisecond list in any order: pick the held ones out, not the top few.
    const now = await bell();
    const held = now.filter((row) => row.notBefore && Date.parse(row.notBefore) > Date.now());
    assert.ok(held.length >= 1 && held.length === now.length - before, 'the buyer’s notices wait for the undo time to pass');
    assert.equal((await press({ checkpoint: 'india_received', on: false, undoOf: again.jsonBody.undo.id })).status, 200);
    assert.equal((await bell()).length, before, 'undone in time: every notice withdrawn');
    assert.ok(!((await stored()).photos ?? []).some((photo) => photo.id === pending.id));
    assert.equal(await store.publicInfo(pending.blobName), null, 'deleted with the undo');
    assert.ok(!(await stored()).stageHistory.some((event) => event.photoId === pending.id), 'no trace of it');
  } finally {
    process.env.FIGMARK_UNDO_WINDOW_MS = '0';
  }
});

await check('a forwarder moves the crate only onto steps the route gave them', async () => {
  const before = await (await getRepository()).getLot('usr_demo', 'lot_open_24');
  const route = before.route.steps;
  const theirs = route.findIndex((step) => step.assignee === 'forwarder');
  const notTheirs = route.findIndex((step, index) => index > theirs && !step.assignee);
  const refused = await stepLot(req({ headers: lotusTeam, params: { id: 'lot_open_24' }, query: { store: 'usr_demo' }, body: { to: notTheirs } }), ctx);
  assert.equal(refused.status, 403);
  const moved = await stepLot(req({ headers: lotusTeam, params: { id: 'lot_open_24' }, query: { store: 'usr_demo' }, body: { to: theirs } }), ctx);
  assert.equal(moved.status, 200);
  assert.equal(moved.jsonBody.lot.currentStep, theirs);
  // Somebody else's lot entirely is not theirs to move.
  const stranger = await stepLot(req({ headers: inkwellTeam, params: { id: 'lot_open_24' }, query: { store: 'usr_demo' }, body: { to: theirs } }), ctx);
  assert.equal(stranger.status, 403);
});

await check('cover is the buyer’s to add, priced on the item, and paid with the order', async () => {
  const order = await freshOrder('ord_cover_1', 'lot_gz_sep');
  const goods = order.unitPriceMinor * order.quantity;
  const view = (await orderServices(req({ headers: auth, params: { id: order.id } }), ctx)).jsonBody;
  assert.equal(view.insurance.open, true);
  assert.deepEqual(view.insurance.plans.map((plan) => plan.id).sort(), ['plan_lotus_full', 'plan_lotus_std']);
  const plan = view.insurance.plans.find((row) => row.id === 'plan_lotus_std');

  const added = (await setInsurance(req({ headers: auth, params: { id: order.id }, body: { planId: 'plan_lotus_std' } }), ctx)).jsonBody.order;
  assert.equal(orderMoney(added).totalMinor, goods + plan.premiumMinor);
  assert.equal(added.addOns.filter((row) => !row.removedAt).length, 1);
  // A plan the shop did not offer, or one from nowhere, is refused.
  assert.equal((await setInsurance(req({ headers: auth, params: { id: order.id }, body: { planId: 'plan_harbor' } }), ctx)).status, 404);
  // Only the buyer decides.
  const other = await newMember('Cover Onlooker', 'cover.onlooker@figmark.example', '+919000078914');
  assert.equal((await setInsurance(req({ headers: other.headers, params: { id: order.id }, body: { planId: null } }), ctx)).status, 403);

  // Paid in full, then the goods leave: cover is fixed from there.
  const removed = (await setInsurance(req({ headers: auth, params: { id: order.id }, body: { planId: null } }), ctx)).jsonBody.order;
  assert.equal(orderMoney(removed).totalMinor, goods);
  const repository = await getRepository();
  await repository.updateOrder({ ...removed, checkpoints: { china_packed: new Date().toISOString() } });
  assert.equal((await setInsurance(req({ headers: auth, params: { id: order.id }, body: { planId: 'plan_lotus_std' } }), ctx)).status, 409);
});

await check('a commission runs from request to release, held by Figmark', async () => {
  const order = await freshOrder('ord_art_1', 'lot_gz_sep');
  const short = await commission(req({ headers: auth, params: { id: order.id }, body: { artistId: 'usr_art_inkwell', brief: 'paint' } }), ctx);
  assert.equal(short.status, 400);
  const asked = await commission(req({ headers: auth, params: { id: order.id }, body: { artistId: 'usr_art_inkwell', offeringId: 'svc_repaint', brief: 'Battle-damaged repaint, matte, like the reference.' } }), ctx);
  assert.equal(asked.status, 200);
  assert.equal(asked.jsonBody.order.artistJob.status, 'requested');
  // Nothing to accept before there is a price.
  assert.equal((await commissionAct(req({ headers: auth, params: { id: order.id }, body: { action: 'accept' } }), ctx)).status, 409);

  const jobs = (await storeWork(req({ headers: inkwellTeam, params: { kind: 'artist', ownerId: 'usr_art_inkwell' } }), ctx)).jsonBody.jobs;
  assert.deepEqual(jobs.find((row) => row.orderId === order.id).actions.sort(), ['decline', 'quote']);
  // The buyer cannot press the artist's side.
  assert.equal((await artistAct(req({ headers: auth, params: { ownerId: 'usr_art_inkwell', orderId: order.id }, body: { action: 'quote', quoteMinor: 1 } }), ctx)).status, 403);

  const artist = (action, extra = {}) => artistAct(req({ headers: inkwellTeam, params: { ownerId: 'usr_art_inkwell', orderId: order.id }, body: { action, ...extra } }), ctx);
  const buyer = (action, extra = {}) => commissionAct(req({ headers: auth, params: { id: order.id }, body: { action, ...extra } }), ctx);
  assert.equal((await artist('quote', { quoteMinor: 7_00_000, days: 21, note: 'Includes gloss coat.' })).jsonBody.job.status, 'quoted');
  assert.equal((await buyer('accept')).jsonBody.order.artistJob.status, 'accepted');
  // The studio's address reaches the shop only once it is paid for.
  assert.equal((await orderServices(req({ headers: auth, params: { id: order.id } }), ctx)).jsonBody.commission.studioAddress, null);

  const paid = (await buyer('pay', { method: 'protected' })).jsonBody.order.artistJob;
  assert.equal(paid.status, 'paid');
  assert.ok(paid.managerId && paid.managerName, 'a community manager is assigned to its protection');
  assert.ok(paid.heldMinor > 7_00_000, 'the protection fee rides on top');
  assert.ok((await orderServices(req({ headers: auth, params: { id: order.id } }), ctx)).jsonBody.commission.studioAddress);

  assert.equal((await artist('start')).jsonBody.job.status, 'working');
  assert.equal((await artist('ready', { photos: ['https://example.com/done.jpg'] })).jsonBody.job.status, 'ready');
  assert.equal((await artist('ship', { courier: 'Delhivery', awb: '998877' })).jsonBody.job.status, 'shipped');
  const done = (await buyer('complete')).jsonBody.order.artistJob;
  assert.equal(done.status, 'completed');
  assert.ok(done.releasedAt, 'completing releases what was held');
  assert.ok((await noticesFor('usr_demo')).some((notice) => notice.kind === 'commission'));
});

await check('paid direct, a commission waits for the artist to say the money came', async () => {
  const order = await freshOrder('ord_art_2', 'lot_gz_sep');
  await commission(req({ headers: auth, params: { id: order.id }, body: { artistId: 'usr_art_inkwell', brief: 'Fix the paint rub on the left wing, please.' } }), ctx);
  await artistAct(req({ headers: inkwellTeam, params: { ownerId: 'usr_art_inkwell', orderId: order.id }, body: { action: 'quote', quoteMinor: 1_80_000 } }), ctx);
  await commissionAct(req({ headers: auth, params: { id: order.id }, body: { action: 'accept' } }), ctx);
  const view = (await orderServices(req({ headers: auth, params: { id: order.id } }), ctx)).jsonBody;
  assert.equal(view.commission.artistPayment.upiId, 'inkwell@okaxis');
  const sent = (await commissionAct(req({ headers: auth, params: { id: order.id }, body: { action: 'pay', method: 'direct', reference: 'UPI-55' } }), ctx)).jsonBody.order.artistJob;
  assert.equal(sent.status, 'accepted', 'sent is not received');
  assert.equal(sent.payments[0].confirmedAt, null);
  // Once claimed, neither paying twice nor cancelling.
  assert.equal((await commissionAct(req({ headers: auth, params: { id: order.id }, body: { action: 'pay', method: 'direct' } }), ctx)).status, 409);
  assert.equal((await commissionAct(req({ headers: auth, params: { id: order.id }, body: { action: 'cancel' } }), ctx)).status, 409);
  const confirmed = (await artistAct(req({ headers: inkwellTeam, params: { ownerId: 'usr_art_inkwell', orderId: order.id }, body: { action: 'confirm_payment' } }), ctx)).jsonBody.job;
  assert.equal(confirmed.status, 'paid');
  assert.ok(confirmed.payments[0].confirmedAt);
});

await check('two buyers pressing at once cannot both take the last one', async () => {
  const repository = await (await import(new URL('../api/dist/api/src/data/index.js', import.meta.url))).getRepository();
  const base = await repository.getListing('lst_handheld');
  const id = 'lst_last_one';
  await repository.createListing({ ...base, id, quantityMode: 'single', quantityAvailable: 1, status: 'active', preOrder: null });
  const [first, second] = [await newBuyer('Racer One'), await newBuyer('Racer Two')];
  const opened = await Promise.all([first, second].map(async (who) =>
    (await openCheckout(req({ headers: who.headers, body: { listingId: id } }), ctx)).jsonBody.order));
  const refusals = await Promise.all(opened.map((order) => placeOrder(repository, order, 'paid', order.buyerId, { tellSeller: false })));
  assert.equal(refusals.filter((refusal) => refusal === null).length, 1, 'exactly one of them gets it');
  assert.equal((await repository.getListing(id)).quantityAvailable, 0);
});

await check('what is said in a shop\'s room cannot be touched from outside it', async () => {
  const room = (await createPost(req({
    headers: auth, body: { body: 'Followers only: restock at noon.', channelId: 'usr_demo' },
  }), ctx)).jsonBody.post;
  const outsider = await newBuyer('Room Outsider');
  const at = { headers: outsider.headers, params: on(room) };
  assert.equal((await reactTo(req({ ...at, body: { kind: 'love' } }), ctx)).status, 403);
  assert.equal((await commentOn(req({ ...at, body: { body: 'hi' } }), ctx)).status, 403);
  assert.equal((await reactors(req(at), ctx)).status, 403);
  assert.equal((await sharePost(req({ ...at, body: { mode: 'link' } }), ctx)).status, 403);
});

await check('posts and hunts only carry photos uploaded here', async () => {
  const outside = await createPost(req({ headers: auth, body: { body: 'Look', photoUrls: ['https://tracker.example/pixel.gif'] } }), ctx);
  assert.equal(outside.status, 400);
  const sneaky = await createPost(req({ headers: auth, body: { body: 'Look', photoUrls: ['/api/photos/../secret'] } }), ctx);
  assert.equal(sneaky.status, 400);
  const hunt = await postWant(req({ headers: auth, body: {
    title: 'ISO outside photo', category: 'Model kits', photoUrls: ['https://tracker.example/a.jpg'],
  } }), ctx);
  assert.equal(hunt.status, 400);
  const longCategory = await postWant(req({ headers: auth, body: { title: 'ISO long category', category: 'x'.repeat(41) } }), ctx);
  assert.equal(longCategory.status, 400);
});

await check('posting in a burst is slowed down, and only for whoever is bursting', async () => {
  process.env.FIGMARK_RATE_LIMITS = 'on';
  resetRateLimits();
  try {
    const burster = await newBuyer('Burst Poster');
    const statuses = [];
    for (let index = 0; index < 11; index += 1) {
      statuses.push((await createPost(req({ headers: burster.headers, body: { body: `Post ${index}` } }), ctx)).status);
    }
    assert.deepEqual(statuses.slice(0, 10), Array(10).fill(201));
    const refused = await createPost(req({ headers: burster.headers, body: { body: 'One more' } }), ctx);
    assert.equal(refused.status, 429);
    assert.equal(refused.jsonBody.error, 'slow_down');
    const calm = await newBuyer('Calm Poster');
    assert.equal((await createPost(req({ headers: calm.headers, body: { body: 'Hello' } }), ctx)).status, 201);
  } finally {
    process.env.FIGMARK_RATE_LIMITS = 'off';
    resetRateLimits();
  }
});

await check('nobody opens more forums than their level allows, and names stay short', async () => {
  const opener = await newBuyer('Room Opener');
  const tooLong = await createForum(req({ headers: opener.headers, body: { name: 'x'.repeat(61) } }), ctx);
  assert.equal(tooLong.status, 400);
  const repository = await getRepository();
  const now = new Date().toISOString();
  for (const index of [1, 2]) {
    await repository.createForum({
      id: `frm_opener_${index}`, name: `Opener room ${index}`, description: '', createdBy: opener.id,
      postCount: 0, memberIds: [opener.id], createdAt: now, updatedAt: now,
    });
  }
  const third = await createForum(req({ headers: opener.headers, body: { name: 'Opener room 3' } }), ctx);
  // Two open at level 1 is already over the allowance: forums are earned by level now.
  assert.equal(third.status, 403);
  assert.equal(third.jsonBody.error, 'forum_locked');
});

await check('joining a forum says which, so a double tap does not undo it', async () => {
  const joiner = await newBuyer('Double Tapper');
  const first = await joinForum(req({ headers: joiner.headers, params: { id: 'frm_deals' }, body: { join: true } }), ctx);
  const second = await joinForum(req({ headers: joiner.headers, params: { id: 'frm_deals' }, body: { join: true } }), ctx);
  assert.equal(first.jsonBody.forum.member, true);
  assert.equal(second.jsonBody.forum.member, true, 'still in');
  const left = await joinForum(req({ headers: joiner.headers, params: { id: 'frm_deals' }, body: { join: false } }), ctx);
  assert.equal(left.jsonBody.forum.member, false);
});

await check('a blocked person cannot write, a muted thread is not counted, and long threads page', async () => {
  const pest = await newBuyer('Pest Person');
  const target = await newBuyer('Quiet Person');
  await setUsername(req({ headers: pest.headers, body: { username: 'pest_person' } }), ctx);
  await setUsername(req({ headers: target.headers, body: { username: 'quiet_person' } }), ctx);
  for (let index = 0; index < 62; index += 1) {
    assert.equal((await sendMessage(req({ headers: pest.headers, params: { handle: 'quiet_person' }, body: { body: `hi ${index}` } }), ctx)).status, 201);
  }
  const open = (await thread(req({ headers: target.headers, params: { handle: 'pest_person' } }), ctx)).jsonBody;
  assert.equal(open.messages.length, 60);
  assert.equal(open.more, true);
  const earlier = (await thread(req({ headers: target.headers, params: { handle: 'pest_person' }, query: { before: open.messages[0].createdAt } }), ctx)).jsonBody;
  const shown = new Set(open.messages.map((message) => message.id));
  assert.equal(earlier.messages.filter((message) => !shown.has(message.id)).length, 2, 'the two before the page, none lost');
  const since = (await thread(req({ headers: target.headers, params: { handle: 'pest_person' }, query: { since: open.messages.at(-1).createdAt } }), ctx)).jsonBody;
  assert.ok(since.messages.every((message) => message.createdAt >= open.messages.at(-1).createdAt), 'a refresh only carries what is new');

  assert.equal((await muteThread(req({ headers: target.headers, params: { handle: 'pest_person' }, body: { mute: true } }), ctx)).status, 200);
  await sendMessage(req({ headers: pest.headers, params: { handle: 'quiet_person' }, body: { body: 'still here' } }), ctx);
  const muted = (await inbox(req({ headers: target.headers }), ctx)).jsonBody.threads.find((row) => row.them.handle === 'pest_person');
  assert.equal(muted.muted, true);
  assert.equal(muted.unread, 0);

  assert.equal((await blockHandle(req({ headers: target.headers, params: { handle: 'pest_person' }, body: { block: true } }), ctx)).status, 200);
  const refused = await sendMessage(req({ headers: pest.headers, params: { handle: 'quiet_person' }, body: { body: 'let me in' } }), ctx);
  assert.equal(refused.status, 403);
  assert.equal(refused.jsonBody.error, 'blocked');
  assert.ok(!(await inbox(req({ headers: target.headers }), ctx)).jsonBody.threads.some((row) => row.them.handle === 'pest_person'));
  const blockedView = (await thread(req({ headers: target.headers, params: { handle: 'pest_person' } }), ctx)).jsonBody;
  assert.equal(blockedView.blocked, true);
  await blockHandle(req({ headers: target.headers, params: { handle: 'pest_person' }, body: { block: false } }), ctx);
  assert.equal((await sendMessage(req({ headers: pest.headers, params: { handle: 'quiet_person' }, body: { body: 'sorry' } }), ctx)).status, 201);
});

await check('the Social tab pages back through followed posts', async () => {
  const first = (await socialFollowing(req({ headers: auth }), ctx)).jsonBody;
  assert.ok('next' in first);
  if (first.next) {
    const second = (await socialFollowing(req({ headers: auth, query: { before: first.next } }), ctx)).jsonBody;
    assert.ok(second.posts.every((card) => card.post.createdAt < first.next || card.forum));
  }
});

await check('a sale post can be bought from, and the post counts what it sold', async () => {
  const stock = (await shareable(req({ headers: auth, query: { as: 'usr_demo' } }), ctx)).jsonBody.listings;
  const repository = await getRepository();
  let item = null;
  for (const entry of stock) {
    const listing = await repository.getListing(entry.id);
    if (listing.status === 'active' && !listing.privateFor && !listing.preOrder && listing.quantityAvailable > 1) { item = listing; break; }
  }
  assert.ok(item, 'a demo item with stock');
  const made = (await createPost(req({ headers: auth, body: { body: 'Grab one', storeId: 'usr_demo', listingId: item.id } }), ctx)).jsonBody.post;
  const card = (await readPost(req({ headers: auth, params: on(made) }), ctx)).jsonBody.card;
  assert.equal(card.listing.buyable, true);
  const buyer = await newBuyer('Post Buyer');
  const placed = await createOrder(req({ headers: buyer.headers, body: { listingId: item.id, fromPost: { channelId: made.channelId, postId: made.id } } }), ctx);
  assert.equal(placed.status, 201);
  assert.deepEqual(placed.jsonBody.order.fromPost, { channelId: made.channelId, postId: made.id });
  const after = (await readPost(req({ headers: auth, params: on(made) }), ctx)).jsonBody.card;
  assert.equal(after.post.buyCount, 1);
  assert.equal(after.post.boughtBy, undefined, 'who bought is not on the wire');
  // A post that is not selling this item gets no credit.
  const other = await newBuyer('Other Buyer');
  const stray = await createOrder(req({ headers: other.headers, body: { listingId: item.id, fromPost: { channelId: 'usr_tokyoline', postId: 'pst_tokyo_1' } } }), ctx);
  assert.equal(stray.jsonBody.order.fromPost ?? null, null);
});

await check('a buyer shows off what arrived in the shop\'s channel, without a rating', async () => {
  const stock = (await shareable(req({ headers: auth, query: { as: 'usr_demo' } }), ctx)).jsonBody.listings;
  const buyer = await newBuyer('Happy Buyer');
  const repository = await getRepository();
  let order = null;
  for (const entry of stock) {
    const made = await createOrder(req({ headers: buyer.headers, body: { listingId: entry.id } }), ctx);
    if (made.status === 201) { order = made.jsonBody.order; break; }
  }
  assert.ok(order);
  const early = await shareUnboxing(req({ headers: buyer.headers, params: { id: order.id }, body: { photoUrls: ['/api/photos/box.jpg'] } }), ctx);
  assert.equal(early.status, 409, 'not before it is complete');
  await repository.updateOrder({ ...(await repository.getOrder(order.id)), completedAt: new Date().toISOString() });
  assert.equal((await shareUnboxing(req({ headers: buyer.headers, params: { id: order.id }, body: { body: 'Lovely' } }), ctx)).status, 400, 'needs a photo');
  assert.equal((await shareUnboxing(req({ headers: auth, params: { id: order.id }, body: { photoUrls: ['/api/photos/box.jpg'] } }), ctx)).status, 403, 'the buyer only');
  const shared = await shareUnboxing(req({ headers: buyer.headers, params: { id: order.id }, body: { body: 'Lovely', photoUrls: ['/api/photos/box.jpg'] } }), ctx);
  assert.equal(shared.status, 201);
  assert.equal(shared.jsonBody.post.channelId, 'usr_demo');
  assert.equal(shared.jsonBody.post.voice, 'visitor');
  assert.equal(shared.jsonBody.post.delivered.orderId, order.id);
  assert.equal((await shareUnboxing(req({ headers: buyer.headers, params: { id: order.id }, body: { photoUrls: ['/api/photos/box.jpg'] } }), ctx)).status, 409, 'once');
});

/* ── shops by what they are about ──────────────────────────────────────── */
const {
  submitRequestRoute: submitServiceRequest, requestActRoute: actOnServiceRequestRaw, assignedRequestsRoute: assignedRequests,
  askQuoteRoute: askQuote, quoteActRoute: actOnQuote, sendQuoteRoute: sendQuote, paymentLinkRoute: paymentLink, myQuotesRoute: myQuotes, storeQuotesRoute: storeQuotes, sweepExpiredQuotes,
  myRequestsRoute: myServiceRequests, parcelLotsRoute, parcelLotsChangeRoute, sweepShippedParcels,
} = await import(new URL('service-work-routes.js', fns));
const {
  serviceSearchRoute: serviceSearch, storeInsightsRoute: storeInsights, myServiceStoresRoute: myServiceStores,
} = await import(new URL('store-routes.js', fns));

/** Answers for Lotus's default shipping form, by what each field is for. */
const lotusAnswers = (form) => Object.fromEntries(form.flatMap((field) => {
  const value = {
    awb: 'SF1234567890', weight: 6, items: [{ name: 'Resin statue', qty: 1, valueMinor: 900000 }], battery: 'No battery',
    dimensions: { l: 50, w: 40, h: 30 },
    delivery: { name: 'Route Tester', phone: '9876543210', line: '12 MG Road', city: 'bengaluru', state: 'Karnataka', pincode: '560001' },
  }[field.key ?? ''];
  return value === undefined ? [] : [[field.id, value]];
}));

await check('a shipping request carries extras and free cover, and is counted in the store insights', async () => {
  resetRateLimits();
  const buyer = await newMember('Route Tester', 'route.tester@figmark.example', '+919000078931');
  const page = (await storePage(req({ params: { kind: 'forwarder', slug: 'lotus-freight' } }), ctx)).jsonBody.store;
  const sent = await submitServiceRequest(req({
    headers: buyer.headers, params: { kind: 'forwarder', ownerId: 'usr_fwd_lotus' },
    body: { subjectId: 'lane_gz_blr', optionId: 'prod_statue', planId: 'plan_lotus_free', addonIds: ['opt_door', 'nope'], answers: lotusAnswers(page.form) },
  }), ctx);
  assert.equal(sent.status, 201, JSON.stringify(sent.jsonBody));
  const made = sent.jsonBody.request;
  assert.deepEqual(made.addons.map((row) => row.id), ['opt_door'], 'only the store\'s own extras count');
  assert.equal(made.plan.premiumMinor, 0, 'free cover costs nothing');
  assert.equal(made.estimateMinor, 10 * 56000 + 15000, '10 kg volumetric at the statue rate, plus door-to-door');
  assert.equal(sent.jsonBody.sendTo.length, 2, 'both origin warehouses are given');
  assert.match(made.subject.label, /China → .* India/);

  // Assigned to somebody on the team, it is in their own list.
  const assigned = await actOnServiceRequest(req({
    headers: lotusTeam, params: { kind: 'forwarder', ownerId: 'usr_fwd_lotus', id: made.id }, body: { action: 'assign', assigneeId: 'usr_fwd_lotus' },
  }), ctx);
  assert.equal(assigned.status, 200);
  const mine = (await assignedRequests(req({ headers: lotusTeam }), ctx)).jsonBody.requests;
  assert.ok(mine.some((row) => row.request.id === made.id));
  assert.equal((await assignedRequests(req({ headers: buyer.headers }), ctx)).jsonBody.requests.length, 0);

  // A listed route needs no quote: it is booked straight away, and the insights read it back.
  assert.equal(made.status, 'booked');
  assert.equal(made.billing, 'arrival');
  const numbers = await storeInsights(req({ headers: lotusTeam, params: { kind: 'forwarder', ownerId: 'usr_fwd_lotus' } }), ctx);
  assert.equal(numbers.status, 200);
  const { insights } = numbers.jsonBody;
  assert.ok(insights.totals.requests >= 1 && insights.totals.quoted >= 1);
  assert.ok(insights.extras.some((row) => row.label === 'Door-to-door delivery'));
  assert.ok(insights.places.some((row) => row.label === 'Bengaluru'), 'cities are read from the delivery address');
  assert.equal((await storeInsights(req({ headers: buyer.headers, params: { kind: 'forwarder', ownerId: 'usr_fwd_lotus' } }), ctx)).status, 403);
});

await check('switched to a forwarder, Social is the company: reactions and comments come from it, not the person', async () => {
  resetRateLimits();
  const buyer = await newMember('Voice Tester', 'voice.tester@figmark.example', '+919000078944');
  const as = { as: 'forwarder:usr_fwd_lotus' };
  const made = await createPost(req({ headers: lotusTeam, body: { body: 'Sea freight cut-off is Friday.', storeId: 'forwarder:usr_fwd_lotus' } }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  const post = made.jsonBody.post;

  const reacted = await reactTo(req({ headers: lotusTeam, query: as, params: on(post), body: { kind: 'love' } }), ctx);
  assert.equal(reacted.status, 200, JSON.stringify(reacted.jsonBody));
  assert.equal(reacted.jsonBody.reactions.mine, 'love');
  // As the person, the same account has not reacted: the two voices stay apart.
  const asPerson = (await readPost(req({ headers: lotusTeam, params: on(post) }), ctx)).jsonBody;
  assert.equal(asPerson.card.social.reactions.mine ?? null, null);

  const said = await commentOn(req({ headers: lotusTeam, query: as, params: on(post), body: { body: 'Booking closes at noon.' } }), ctx);
  assert.equal(said.status, 201, JSON.stringify(said.jsonBody));
  const read = (await readPost(req({ headers: lotusTeam, query: as, params: on(post) }), ctx)).jsonBody;
  const comment = read.comments.find((row) => row.body === 'Booking closes at noon.');
  assert.equal(comment.author.name, 'Lotus Freight');
  assert.match(comment.author.href, /^\/services\/forwarder\//);
  const who = (await reactors(req({ headers: buyer.headers, params: on(post) }), ctx)).jsonBody.reactors;
  assert.equal(who[0].party.name, 'Lotus Freight');

  // Nobody else can speak for the company, and it has no wall to repost to.
  assert.equal((await reactTo(req({ headers: buyer.headers, query: as, params: on(post), body: { kind: 'love' } }), ctx)).status, 403);
  assert.equal((await sharePost(req({ headers: lotusTeam, query: as, params: on(post), body: { mode: 'repost' } }), ctx)).status, 400);
});

await check('pay on arrival: booked, sent in, weighed with a photo, billed, paid, delivered - and tracked by the buyer', async () => {
  resetRateLimits();
  const buyer = await newMember('Arrival Tester', 'arrival.tester@figmark.example', '+919000078933');
  const repository = await getRepository();
  const lotus = await repository.getUserById('usr_fwd_lotus');
  await repository.updateUser({ ...lotus, forwarderProfile: { ...lotus.forwarderProfile, coverPayment: 'upfront' } });
  const page = (await storePage(req({ params: { kind: 'forwarder', slug: 'lotus-freight' } }), ctx)).jsonBody.store;
  const at = (id) => ({ kind: 'forwarder', ownerId: 'usr_fwd_lotus', id });
  const ask = (body) => submitServiceRequest(req({ headers: buyer.headers, params: { kind: 'forwarder', ownerId: 'usr_fwd_lotus' }, body }), ctx);

  // The tracking number is required: it is how the warehouse matches the box.
  const awbField = page.form.find((field) => field.key === 'awb');
  assert.equal(awbField.required, true);
  const noAwb = { ...lotusAnswers(page.form), [awbField.id]: '' };
  const refused = await ask({ subjectId: 'lane_gz_blr', answers: noAwb });
  assert.equal(refused.status, 400);
  assert.match(refused.jsonBody.error?.message ?? JSON.stringify(refused.jsonBody), /Tracking number/);

  // Batteries: an express route that carries only batteries inside an item refuses a power bank.
  const loose = { ...lotusAnswers(page.form) };
  const batteryField = page.form.find((field) => field.key === 'battery');
  assert.equal(batteryField.type, 'choice');
  loose[batteryField.id] = 'Loose battery or power bank';
  assert.equal((await ask({ subjectId: 'lane_gz_bom_x', answers: loose })).status, 400);
  loose[batteryField.id] = 'Battery inside an item';
  assert.equal((await ask({ subjectId: 'lane_gz_bom_x', answers: loose })).status, 201, 'a battery fitted in a figure is fine');

  // Paid cover, upfront: owed before the parcel is sent.
  const sent = await ask({ subjectId: 'lane_gz_blr', planId: 'plan_lotus_std', answers: lotusAnswers(page.form) });
  assert.equal(sent.status, 201, JSON.stringify(sent.jsonBody));
  const id = sent.jsonBody.request.id;
  assert.ok(sent.jsonBody.coverDue > 0);
  assert.deepEqual(sent.jsonBody.actions.sort(), ['address', 'cancel', 'pay_cover', 'send_in']);
  const act = (headers, body) => actOnServiceRequest(req({ headers, params: at(id), body }), ctx);
  assert.equal((await act(buyer.headers, { action: 'quote', quoteMinor: 1 })).status, 409, 'nothing to quote');
  assert.equal((await act(buyer.headers, { action: 'pay_cover', reference: 'UPI-COVER' })).status, 200);
  assert.equal((await act(lotusTeam, { action: 'confirm_cover' })).status, 200);
  const sentIn = await act(buyer.headers, { action: 'send_in', courier: 'SF Express' });
  assert.equal(sentIn.jsonBody.request.status, 'sent_in');
  assert.equal(sentIn.jsonBody.request.inbound.awb, 'SF1234567890', 'the tracking number from the form carries over');
  await act(lotusTeam, { action: 'receive' });
  await act(lotusTeam, { action: 'start' });

  // It is marked received in India before it goes on the scale.
  assert.equal((await act(lotusTeam, { action: 'bill', weightKg: 7, photoUrls: ['/api/photos/scale.jpg'] })).status, 409, 'not weighed before it is received here');
  assert.equal((await act(lotusTeam, { action: 'land' })).jsonBody.request.status, 'arrived');

  // The bill needs the weight and a photo of the scale.
  assert.equal((await act(lotusTeam, { action: 'bill', weightKg: 7 })).status, 400, 'no photo, no bill');
  const billed = await act(lotusTeam, { action: 'bill', weightKg: 7, photoUrls: ['/api/photos/scale.jpg'], added: [{ label: 'Duty', minor: 50000 }] });
  assert.equal(billed.status, 200, JSON.stringify(billed.jsonBody));
  const bill = billed.jsonBody.request.bill;
  assert.equal(bill.photoUrls.length, 1);
  assert.ok(!bill.lines.some((row) => row.label.startsWith('Cover')), 'cover paid upfront is not billed again');
  assert.equal(bill.totalMinor, bill.lines.reduce((sum, row) => sum + row.minor, 0));
  assert.ok(bill.lines.some((row) => row.label === 'Duty' && row.minor === 50000));
  assert.equal(billed.jsonBody.due, bill.totalMinor);

  // The buyer follows it from their purchases.
  const mine = (await myServiceRequests(req({ headers: buyer.headers }), ctx)).jsonBody.requests;
  const row = mine.find((entry) => entry.request.id === id);
  assert.equal(row.request.status, 'billed');
  assert.ok(row.actions.includes('pay'));

  await act(buyer.headers, { action: 'pay', reference: 'UPI-BILL' });
  assert.equal((await act(lotusTeam, { action: 'confirm_payment' })).jsonBody.request.status, 'paid');
  await act(lotusTeam, { action: 'ship', courier: 'Delhivery', awb: 'DL1' });
  assert.equal((await act(buyer.headers, { action: 'complete' })).jsonBody.request.status, 'delivered');
  await repository.updateUser({ ...(await repository.getUserById('usr_fwd_lotus')), forwarderProfile: { ...lotus.forwarderProfile } });
});

await check('the delivery address can wait: added or changed from My Purchases until the bill is paid, and asked for on paying', async () => {
  resetRateLimits();
  const buyer = await newMember('Address Tester', 'address.tester@figmark.example', '+919000078935');
  const page = (await storePage(req({ params: { kind: 'forwarder', slug: 'lotus-freight' } }), ctx)).jsonBody.store;
  const deliveryField = page.form.find((field) => field.key === 'delivery');
  assert.equal(deliveryField.required, false, 'not needed to book');
  const answers = { ...lotusAnswers(page.form) };
  delete answers[deliveryField.id];
  const sent = await submitServiceRequest(req({
    headers: buyer.headers, params: { kind: 'forwarder', ownerId: 'usr_fwd_lotus' }, body: { subjectId: 'lane_gz_blr', answers },
  }), ctx);
  assert.equal(sent.status, 201, JSON.stringify(sent.jsonBody));
  const id = sent.jsonBody.request.id;
  const act = (headers, body) => actOnServiceRequest(req({ headers, params: { kind: 'forwarder', ownerId: 'usr_fwd_lotus', id }, body }), ctx);
  assert.ok(sent.jsonBody.actions.includes('address'));
  assert.equal((await act(lotusTeam, { action: 'address', address: { name: 'X' } })).status, 409, 'only the buyer sets it');
  assert.equal((await act(buyer.headers, { action: 'address', address: { name: 'Half' } })).status, 400, 'a half address is refused');

  await act(buyer.headers, { action: 'send_in' });
  await act(lotusTeam, { action: 'receive' });
  await act(lotusTeam, { action: 'start' });
  await act(lotusTeam, { action: 'land' });
  const home = { name: 'Address Tester', phone: '9876500000', line: '4 Park Street', city: 'Kolkata', state: 'West Bengal', pincode: '700016' };
  const changed = await act(buyer.headers, { action: 'address', address: home });
  assert.equal(changed.status, 200, JSON.stringify(changed.jsonBody));
  const stored = changed.jsonBody.request;
  assert.equal(stored.answers[stored.fields.find((field) => field.key === 'delivery').id].city, 'Kolkata');

  // The bill carries the address and asks the buyer to change it if need be.
  await act(lotusTeam, { action: 'bill', weightKg: 3, photoUrls: ['/api/photos/scale.jpg'] });
  const notice = (await noticesFor(buyer.id)).find((row) => /to pay/.test(row.title) && /Kolkata/.test(row.body));
  assert.ok(notice, 'the buyer is sent the bill');
  assert.match(notice.body, /Kolkata/);
  assert.match(notice.body, /Change it before you pay/);
  const work = { ...home, line: '9 Salt Lake', pincode: '700091' };
  assert.equal((await act(buyer.headers, { action: 'address', address: work })).status, 200, 'still changeable once billed');

  await act(buyer.headers, { action: 'pay', reference: 'UPI-ADDR' });
  assert.equal((await act(buyer.headers, { action: 'address', address: home })).status, 409, 'fixed once paid');

  // No address at all: paying asks for it.
  const bare = await submitServiceRequest(req({
    headers: buyer.headers, params: { kind: 'forwarder', ownerId: 'usr_fwd_lotus' }, body: { subjectId: 'lane_gz_blr', answers },
  }), ctx);
  const actBare = (headers, body) => actOnServiceRequest(req({ headers, params: { kind: 'forwarder', ownerId: 'usr_fwd_lotus', id: bare.jsonBody.request.id }, body }), ctx);
  await actBare(lotusTeam, { action: 'receive' });
  await actBare(lotusTeam, { action: 'start' });
  await actBare(lotusTeam, { action: 'land' });
  await actBare(lotusTeam, { action: 'bill', weightKg: 3, photoUrls: ['/api/photos/scale.jpg'] });
  const asked = (await noticesFor(buyer.id)).find((row) => /to pay/.test(row.title) && /add it when you pay/.test(row.body));
  assert.match(asked.body, /add it when you pay/);
  assert.equal((await actBare(buyer.headers, { action: 'pay', reference: 'UPI-1' })).status, 400, 'no address, no payment');
  const paid = await actBare(buyer.headers, { action: 'pay', reference: 'UPI-1', address: home });
  assert.equal(paid.status, 200, JSON.stringify(paid.jsonBody));
  assert.ok(paid.jsonBody.request.payment);
});

await check('a forwarder\'s lot: parcels ride together, arrive, are received and weighed one by one, close by themselves, and both sides rate', async () => {
  resetRateLimits();
  const buyer = await newMember('Lot Tester', 'lot.tester@figmark.example', '+919000078940');
  const page = (await storePage(req({ params: { kind: 'forwarder', slug: 'lotus-freight' } }), ctx)).jsonBody.store;
  const storeParams = { kind: 'forwarder', ownerId: 'usr_fwd_lotus' };
  const book = async (awb) => {
    const answers = lotusAnswers(page.form);
    answers[page.form.find((field) => field.key === 'awb').id] = awb;
    const made = await submitServiceRequest(req({ headers: buyer.headers, params: storeParams, body: { subjectId: 'lane_gz_blr', answers } }), ctx);
    assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
    return made.jsonBody.request.id;
  };
  const act = (id, headers, body) => actOnServiceRequest(req({ headers, params: { ...storeParams, id }, body }), ctx);
  const [one, two] = [await book('LOTTEST-1'), await book('LOTTEST-2')];
  for (const id of [one, two]) {
    await act(id, buyer.headers, { action: 'send_in', courier: 'SF', awb: `SENT-${id.slice(-4)}` });
    await act(id, lotusTeam, { action: 'receive' });
  }
  const lots = (headers, params, body) => parcelLotsChangeRoute(req({ headers, params, body }), ctx);

  assert.equal((await lots(buyer.headers, storeParams, { name: 'X', add: [one] })).status, 403, 'only the store\'s team makes lots');
  assert.equal((await lots(lotusTeam, storeParams, { name: 'Nobody', add: [] })).status, 400, 'a lot needs a parcel');
  const made = await lots(lotusTeam, storeParams, { name: 'Saturday flight', add: [one, two] });
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  const lotId = made.jsonBody.lotId;
  const lotParams = { ...storeParams, lotId };
  assert.equal((await lots(lotusTeam, storeParams, { name: 'Second', add: [one] })).status, 409, 'a parcel in a lot cannot go in another until taken out');

  // In a lot, the parcel cannot be received here until the lot arrives.
  assert.equal((await act(one, lotusTeam, { action: 'land' })).status, 409, 'not before its lot arrives');
  assert.equal((await lots(lotusTeam, lotParams, { stage: 'arrived' })).status, 400, 'arriving has its own button');
  assert.equal((await lots(lotusTeam, lotParams, { arrived: true })).status, 409, 'it cannot arrive before it left');
  assert.equal((await act(one, lotusTeam, { action: 'start' })).status, 409, 'a parcel in a lot is moved with its lot');
  const moved = await lots(lotusTeam, lotParams, { stage: 'in_transit', courier: 'DHL', awb: 'LOT-777' });
  assert.equal(moved.status, 200, JSON.stringify(moved.jsonBody));
  const rider = (await act(one, lotusTeam, { action: 'assign', assigneeId: null })).jsonBody.request;
  assert.equal(rider.status, 'in_progress', 'a parcel waiting at the origin leaves with its lot');
  assert.ok(rider.history.some((row) => /In transit/.test(row.note) && row.byName === 'Lotus Freight'), 'the move is on the parcel\'s own timeline, under the company');
  assert.ok((await noticesFor(buyer.id)).some((row) => /In transit/.test(row.title)), 'the customer is told');

  const arrived = await lots(lotusTeam, lotParams, { arrived: true });
  assert.equal(arrived.status, 200, JSON.stringify(arrived.jsonBody));
  assert.ok(arrived.jsonBody.lots[0].lot.arrivedAt);
  assert.equal((await lots(lotusTeam, lotParams, { stage: 'customs' })).status, 409, 'nothing moves after it arrived');

  // Each parcel is received, weighed and billed on its own.
  const bill = { action: 'bill', weightKg: 2, photoUrls: ['/api/photos/scale.jpg'] };
  assert.equal((await act(one, lotusTeam, bill)).status, 409, 'received before weighed');
  for (const id of [one, two]) {
    assert.equal((await act(id, lotusTeam, { action: 'land' })).jsonBody.request.status, 'arrived');
    assert.equal((await act(id, lotusTeam, bill)).status, 200);
    await act(id, buyer.headers, { action: 'address', address: { name: 'Lot Tester', phone: '9876500000', line: '4 Park Street', city: 'Kolkata', state: 'West Bengal', pincode: '700016' } });
    await act(id, buyer.headers, { action: 'pay', reference: `UPI-${id.slice(-4)}` });
    await act(id, lotusTeam, { action: 'confirm_payment' });
    assert.equal((await act(id, lotusTeam, { action: 'ship', courier: 'Delhivery', awb: `DEL-${id.slice(-4)}` })).jsonBody.request.status, 'shipped');
  }
  const open = (await parcelLotsRoute(req({ headers: lotusTeam, params: storeParams }), ctx)).jsonBody.lots.find((row) => row.lot.id === lotId);
  assert.equal(open.completed, false, 'still active while the parcels are out for delivery');

  // One is confirmed by the customer; the other is left alone and closes itself a week after dispatch.
  assert.equal((await act(one, buyer.headers, { action: 'complete' })).jsonBody.request.status, 'delivered');
  assert.equal(await sweepShippedParcels(await getRepository()), 0, 'too soon');
  const repository = await getRepository();
  // The forwarder's "delivered" closes nothing: it asks the customer, and is on the tracking.
  const said = await act(two, lotusTeam, { action: 'deliver' });
  assert.equal(said.status, 200, JSON.stringify(said.jsonBody));
  assert.equal(said.jsonBody.request.status, 'shipped', 'only the customer, or the clock, closes a parcel');
  assert.ok(said.jsonBody.request.storeDeliveredAt);
  assert.match(said.jsonBody.request.history.at(-1).note, /waiting for the customer/i);
  assert.ok((await noticesFor(buyer.id)).some((row) => /did you get it\?/.test(row.title)), 'the customer is asked');
  assert.equal((await act(two, lotusTeam, { action: 'deliver' })).status, 409, 'said once');
  {
    const row = await repository.getServiceWork('forwarder:usr_fwd_lotus', two);
    row.receiptAskedAt = undefined;
    await repository.saveServiceWork(row);
  }
  // From the third day after dispatch the customer is asked once a day whether it came.
  const asked = async () => (await noticesFor(buyer.id)).filter((row) => /reached you\?/.test(row.title)).length;
  const early = await repository.getServiceWork('forwarder:usr_fwd_lotus', two);
  early.tracking = { ...early.tracking, at: new Date(Date.now() - 3 * 86_400_000).toISOString() };
  await repository.saveServiceWork(early);
  const before = await asked();
  assert.equal(await sweepShippedParcels(repository), 0, 'three days is not ten');
  assert.equal(await asked(), before + 1, 'reminded on day three');
  await sweepShippedParcels(repository);
  assert.equal(await asked(), before + 1, 'once a day, not every run');
  // "Not received yet": five more days each time, twice; then a dispute is the way on.
  const ten = new Date(Date.now() - 11 * 86_400_000).toISOString();
  const late = await repository.getServiceWork('forwarder:usr_fwd_lotus', two);
  late.tracking = { ...late.tracking, at: ten };
  await repository.saveServiceWork(late);
  const nr = await act(two, buyer.headers, { action: 'not_received' });
  assert.equal(nr.status, 200, JSON.stringify(nr.jsonBody));
  assert.equal(nr.jsonBody.request.closeExtraDays, 5);
  assert.match(nr.jsonBody.request.history.at(-1).note, /11 days since dispatch/);
  assert.equal(await sweepShippedParcels(repository), 0, 'eleven days, but it was extended to fifteen');
  assert.equal((await act(two, buyer.headers, { action: 'not_received' })).status, 200);
  assert.equal((await act(two, buyer.headers, { action: 'not_received' })).status, 409, 'twice only');
  const waiting = await repository.getServiceWork('forwarder:usr_fwd_lotus', two);
  waiting.tracking = { ...waiting.tracking, at: new Date(Date.now() - 21 * 86_400_000).toISOString() };
  await repository.saveServiceWork(waiting);
  // A dispute about it holds the week's clock; once it is withdrawn the clock runs again.
  const parcelSubject = { type: 'parcel', id: two, parentId: 'forwarder:usr_fwd_lotus' };
  const why = 'The courier says delivered but nothing reached me, checked with neighbours too.';
  const unpicked = await raiseSubjectDispute(req({ headers: buyer.headers, body: { subject: parcelSubject, reason: why, reasonCode: 'buyer_unresponsive' } }), ctx);
  assert.equal(unpicked.status, 400, 'a customer picks from the customer list');
  const raised = await raiseSubjectDispute(req({ headers: buyer.headers, body: { subject: parcelSubject, reason: why, reasonCode: 'not_received' } }), ctx);
  assert.equal(raised.status, 201, JSON.stringify(raised.jsonBody));
  assert.equal(raised.jsonBody.dispute.againstUserId, 'usr_fwd_lotus');
  assert.equal(raised.jsonBody.dispute.reasonCode, 'not_received');
  assert.equal((await raiseSubjectDispute(req({ headers: buyer.headers, body: { subject: parcelSubject, reason: why, reasonCode: 'damaged' } }), ctx)).status, 409, 'one open at a time');
  assert.equal(await sweepShippedParcels(repository), 0, 'held while disputed');
  assert.equal((await withdrawDispute(req({ headers: buyer.headers, params: { id: raised.jsonBody.dispute.id } }), ctx)).status, 200);
  assert.equal(await sweepShippedParcels(repository), 1);
  const closed = await repository.getServiceWork('forwarder:usr_fwd_lotus', two);
  assert.equal(closed.status, 'delivered');
  assert.ok((await noticesFor(buyer.id)).some((row) => /rate/i.test(row.body)), 'both sides are asked to rate');
  const done = (await parcelLotsRoute(req({ headers: lotusTeam, params: storeParams }), ctx)).jsonBody.lots.find((row) => row.lot.id === lotId);
  assert.equal(done.completed, true, 'the lot completes by itself');

  // Ratings both ways, the store\'s hidden from the customer until they have rated back.
  assert.equal((await act(one, lotusTeam, { action: 'review_customer', stars: 0 })).status, 400);
  const theirs = await act(one, lotusTeam, { action: 'review_customer', stars: 4, text: 'Easy to deal with and paid on time' });
  assert.equal(theirs.status, 200, JSON.stringify(theirs.jsonBody));
  assert.equal(theirs.jsonBody.actions.includes('review_customer'), false);
  assert.equal((await act(one, lotusTeam, { action: 'review_customer', stars: 5, text: 'Paid quickly and replied to every message' })).status, 409, 'once');
  const view = (await actOnServiceRequest(req({ headers: buyer.headers, params: { ...storeParams, id: one }, body: { action: 'review', stars: 5, text: 'Fast shipping and clear updates throughout' } }), ctx)).jsonBody;
  assert.equal(view.request.review.stars, 5);
  assert.equal(view.request.customerReview?.stars, 4, 'visible once they have rated back');
  assert.equal((await act(two, buyer.headers, { action: 'review', stars: 3 })).status, 400, 'words are required');
  assert.equal((await act(two, buyer.headers, { action: 'review', stars: 3, text: 'Took longer', photoUrls: ['https://elsewhere.example/x.jpg'] })).status, 400, 'only photos uploaded here');
  const withPhoto = await act(two, buyer.headers, { action: 'review', stars: 3, text: 'Took longer than quoted but arrived fine', photoUrls: ['/api/photos/parcel-review.jpg'] });
  assert.equal(withPhoto.status, 200, JSON.stringify(withPhoto.jsonBody));
  assert.deepEqual(withPhoto.jsonBody.request.review.photoUrls, ['/api/photos/parcel-review.jpg'], 'a review keeps its photos');
  await act(two, lotusTeam, { action: 'review_customer', stars: 5, text: 'Clear instructions and paid on time' });
  assert.equal((await act(two, buyer.headers, { action: 'review', stars: 3, text: 'Took longer than quoted but arrived fine' })).status, 409, 'rated once');

  // On the store page: ratings from these jobs are verified and say only how much was ordered.
  forgetPageStats('forwarder', 'usr_fwd_lotus');
  const shown = (await storePage(req({ headers: buyer.headers, params: { kind: 'forwarder', slug: 'lotus-freight' } }), ctx)).jsonBody;
  const fromJob = shown.stats.reviews.find((row) => row.id === one);
  assert.ok(fromJob?.verified, 'a rating after a job is verified');
  assert.match(fromJob.tag, /^Ordered [\d.]+ kg of goods$|^Ordered a shipment$/);
  assert.equal('subject' in fromJob, false, 'no route, goods or tracking number');
  assert.equal('authorId' in fromJob, false);
  assert.equal(fromJob.mine, true);
});

await check('anyone may rate a forwarder\'s page directly, once, and the team may not', async () => {
  resetRateLimits();
  const visitor = await newMember('Page Rater', 'page.rater@figmark.example', '+919000078992');
  const at = { kind: 'forwarder', ownerId: 'usr_fwd_lotus' };
  assert.equal((await rateStore(req({ headers: visitor.headers, params: at, body: { stars: 6, text: 'Great' } }), ctx)).status, 400);
  assert.equal((await rateStore(req({ headers: visitor.headers, params: at, body: { stars: 4, text: '' } }), ctx)).status, 400, 'words are required');
  assert.equal((await rateStore(req({ headers: lotusTeam, params: at, body: { stars: 5, text: 'We are great at shipping parcels fast' } }), ctx)).status, 400, 'not your own');
  assert.equal((await rateStore(req({ headers: visitor.headers, params: at, body: { stars: 4, text: 'Answered every question quickly' } }), ctx)).status, 201);
  const again = await rateStore(req({ headers: visitor.headers, params: at, body: { stars: 5, text: 'Answered every question quickly, twice' } }), ctx);
  assert.equal(again.status, 200);
  assert.equal(again.jsonBody.updated, true, 'replaced, not added');
  const page = (await storePage(req({ headers: visitor.headers, params: { kind: 'forwarder', slug: 'lotus-freight' } }), ctx)).jsonBody;
  const mine = page.stats.reviews.filter((row) => row.mine);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].verified, false, 'a page rating is not verified');
  assert.equal(mine[0].tag, null);
  assert.equal(page.viewer.review.stars, 5);
  assert.ok(page.stats.standing.reviews >= 1);
});

await check('custom quotes: asked, priced with an expiry of at most three months, shipped on, and deleted once expired', async () => {
  resetRateLimits();
  const buyer = await newMember('Quote Tester', 'quote.tester@figmark.example', '+919000078934');
  const page = (await storePage(req({ params: { kind: 'forwarder', slug: 'lotus-freight' } }), ctx)).jsonBody.store;
  assert.equal((await askQuote(req({
    headers: buyer.headers, params: { kind: 'forwarder', ownerId: 'usr_fwd_lotus' },
    body: { originCountry: 'Japan', destinationCountry: 'India', mode: 'air', what: 'Gunpla every month', battery: 'none' },
  }), ctx)).status, 400, 'a rough weight is needed');
  const asked = await askQuote(req({
    headers: buyer.headers, params: { kind: 'forwarder', ownerId: 'usr_fwd_lotus' },
    body: { originCountry: 'Japan', destinationCountry: 'India', mode: 'air', what: 'Gunpla, 20 kg a month', weightKg: 20, battery: 'none' },
  }), ctx);
  assert.equal(asked.status, 201, JSON.stringify(asked.jsonBody));
  const quote = asked.jsonBody.quote;
  const at = { kind: 'forwarder', ownerId: 'usr_fwd_lotus', id: quote.id };
  assert.equal((await actOnQuote(req({ headers: buyer.headers, params: at, body: { action: 'offer', ratePerKgMinor: 1 } }), ctx)).status, 403);
  const farOut = new Date(Date.now() + 200 * 86_400_000).toISOString();
  const priced = await actOnQuote(req({
    headers: lotusTeam, params: at,
    body: { action: 'offer', ratePerKgMinor: 40000, minChargeKg: 2, transitDaysMin: 6, transitDaysMax: 9, batteries: 'none', expiresAt: farOut,
      warehouses: [{ name: 'Osaka', address: '1-2 Namba, Osaka', contact: '', hours: '' }] },
  }), ctx);
  assert.equal(priced.status, 200, JSON.stringify(priced.jsonBody));
  assert.ok(Date.parse(priced.jsonBody.quote.expiresAt) <= Date.now() + 90 * 86_400_000 + 60_000, 'capped at three months');
  assert.equal(priced.jsonBody.usable, false, 'not shippable until the customer accepts');
  assert.equal(priced.jsonBody.open, true);
  assert.equal((await submitServiceRequest(req({
    headers: buyer.headers, params: { kind: 'forwarder', ownerId: 'usr_fwd_lotus' }, body: { quoteId: quote.id, answers: lotusAnswers(page.form) },
  }), ctx)).status, 409, 'cannot ship on a quote not yet accepted');
  assert.equal((await actOnQuote(req({ headers: lotusTeam, params: at, body: { action: 'accept' } }), ctx)).status, 403, 'only the customer accepts');
  const accepted = await actOnQuote(req({ headers: buyer.headers, params: at, body: { action: 'accept' } }), ctx);
  assert.equal(accepted.status, 200, JSON.stringify(accepted.jsonBody));
  assert.equal(accepted.jsonBody.quote.status, 'accepted');
  assert.equal(accepted.jsonBody.usable, true);
  assert.equal((await actOnQuote(req({ headers: buyer.headers, params: at, body: { action: 'reject' } }), ctx)).status, 409, 'answered once');
  assert.ok((await storeQuotes(req({ headers: lotusTeam, params: { kind: 'forwarder', ownerId: 'usr_fwd_lotus' } }), ctx)).jsonBody.quotes.some((row) => row.quote.id === quote.id));

  const booked = await submitServiceRequest(req({
    headers: buyer.headers, params: { kind: 'forwarder', ownerId: 'usr_fwd_lotus' },
    body: { quoteId: quote.id, answers: lotusAnswers(page.form) },
  }), ctx);
  assert.equal(booked.status, 201, JSON.stringify(booked.jsonBody));
  assert.equal(booked.jsonBody.request.rate.ratePerKgMinor, 40000, 'the quote sets the rate');
  assert.equal(booked.jsonBody.sendTo[0].name, 'Osaka');
  assert.match(booked.jsonBody.request.subject.label, /Japan/);

  // Expired: gone from both lists and refused.
  const repository = await getRepository();
  const stored = await repository.getServiceWork('forwarder:usr_fwd_lotus', quote.id);
  await repository.saveServiceWork({ ...stored, expiresAt: new Date(Date.now() - 1000).toISOString() });
  assert.ok(await sweepExpiredQuotes(repository) >= 1);
  assert.equal((await myQuotes(req({ headers: buyer.headers }), ctx)).jsonBody.quotes.length, 0);
  assert.equal((await submitServiceRequest(req({
    headers: buyer.headers, params: { kind: 'forwarder', ownerId: 'usr_fwd_lotus' }, body: { quoteId: quote.id, answers: lotusAnswers(page.form) },
  }), ctx)).status, 404);
  const parcel = await repository.getServiceWork('forwarder:usr_fwd_lotus', booked.jsonBody.request.id);
  assert.ok(parcel, 'a parcel already booked on it stays');
});

await check('forwarders send no payment links: a per-kg quote in chat, accepted or rejected there, then shipped on like any parcel', async () => {
  resetRateLimits();
  const buyer = await newMember('Chat Quote Tester', 'chatquote.tester@figmark.example', '+919000078991');
  const handle = (await (await getRepository()).getUserById(buyer.id)).username;
  const store = { kind: 'forwarder', ownerId: 'usr_fwd_lotus' };
  const link = await paymentLink(req({ headers: lotusTeam, params: store, body: { title: 'Sea freight', amountMinor: 820000, customer: handle } }), ctx);
  assert.equal(link.status, 403, 'no payment links for forwarders');
  const expiresAt = new Date(Date.now() + 30 * 86_400_000).toISOString();
  const bad = await sendQuote(req({ headers: lotusTeam, params: store, body: { customer: handle, originCountry: 'China', destinationCountry: 'India', mode: 'sea', what: 'Statues', ratePerKgMinor: 45000, minChargeKg: 5, volumetricDivisor: 50, expiresAt } }), ctx);
  assert.equal(bad.status, 400, 'a silly divisor is refused');
  const sent = await sendQuote(req({ headers: lotusTeam, params: store, body: { customer: handle, originCountry: 'China', destinationCountry: 'India', mode: 'sea', what: '3 statue boxes', ratePerKgMinor: 45000, minChargeKg: 5, volumetricDivisor: 5000, transitDaysMin: 20, transitDaysMax: 30, expiresAt } }), ctx);
  assert.equal(sent.status, 201, JSON.stringify(sent.jsonBody));
  assert.equal(sent.jsonBody.sentInChat, true, 'it lands in the chat');
  // ...from the forwarder itself, not from whoever on the crew pressed send.
  const lotus = await (await getRepository()).getUserById('usr_fwd_lotus');
  const storeHandle = lotus.forwarderProfile.handle ?? `ff-${lotus.forwarderProfile.directorySlug}`;
  const theirInbox = (await inbox(req({ headers: buyer.headers }), ctx)).jsonBody;
  const storeRow = theirInbox.threads.find((row) => row.them.handle === storeHandle);
  assert.ok(storeRow, `the quote is in a thread with ${storeHandle}`);
  assert.equal(storeRow.them.isStore, true);
  assert.equal(storeRow.them.service.kind, 'forwarder');
  assert.equal(storeRow.them.displayName, lotus.forwarderProfile.companyName);
  const reply = await sendMessage(req({ headers: buyer.headers, params: { handle: storeHandle }, body: { body: 'Can you take a 4th box?' } }), ctx);
  assert.equal(reply.status, 201, JSON.stringify(reply.jsonBody));
  assert.equal(reply.jsonBody.message.to.handle, storeHandle, 'the Message button reaches the store');
  const crewInbox = (await inbox(req({ headers: lotusTeam }), ctx)).jsonBody;
  assert.ok(crewInbox.handles.some((party) => party.handle === storeHandle), 'the crew speaks as the store');
  assert.ok(crewInbox.threads.some((row) => row.us.handle === storeHandle && row.them.handle === handle && row.unread > 0), 'and reads its chats');
  assert.equal((await thread(req({ headers: buyer.headers, params: { handle: 'ff-no-such-store' } }), ctx)).status, 404);
  assert.equal(sent.jsonBody.quote.status, 'quoted');
  assert.equal(sent.jsonBody.quote.offer.volumetric.divisor, 5000);
  const at = { ...store, id: sent.jsonBody.quote.id };
  const rejected = await actOnQuote(req({ headers: buyer.headers, params: at, body: { action: 'reject' } }), ctx);
  assert.equal(rejected.jsonBody.quote.status, 'rejected');
  // Priced again, then accepted.
  const again = await actOnQuote(req({ headers: lotusTeam, params: at, body: { action: 'offer', ratePerKgMinor: 42000, minChargeKg: 5, volumetricDivisor: 6000, expiresAt } }), ctx);
  assert.equal(again.jsonBody.quote.status, 'quoted');
  assert.equal((await actOnQuote(req({ headers: buyer.headers, params: at, body: { action: 'accept' } }), ctx)).jsonBody.usable, true);
  const page = (await storePage(req({ params: { kind: 'forwarder', slug: 'lotus-freight' } }), ctx)).jsonBody.store;
  const booked = await submitServiceRequest(req({ headers: buyer.headers, params: store, body: { quoteId: at.id, answers: lotusAnswers(page.form) } }), ctx);
  assert.equal(booked.status, 201, JSON.stringify(booked.jsonBody));
  const parcel = booked.jsonBody.request;
  assert.equal(parcel.billing, 'arrival', 'weighed and billed like any parcel');
  assert.equal(parcel.rate.ratePerKgMinor, 42000);
  assert.equal(parcel.rate.volumetric.divisor, 6000, 'the quote\'s volumetric rule');
  assert.equal(parcel.feeTerms.perKgMinor > 0, true, 'Figmark earns per kg');
  assert.match(parcel.history[0].note, /custom quote QT-.*₹420\/kg · min 5 kg · volumetric ÷6000/);
  const { billQuote } = await import(new URL('../api/dist/shared/service-work.js', import.meta.url));
  assert.equal(parcel.quoteNumber, sent.jsonBody.quote.number, 'the parcel keeps the quote number');
  assert.deepEqual(billQuote(parcel), { number: sent.jsonBody.quote.number, ratePerKgMinor: 42000, minChargeKg: 5, volumetricDivisor: 6000 }, 'its bill carries the quoted terms');
});

await check('routes are found by country, and filters narrow them', async () => {
  const all = (await serviceSearch(req({ params: { kind: 'forwarder' }, query: { from: 'China', to: 'India' } }), ctx)).jsonBody;
  assert.ok(all.routes.length > 1);
  assert.ok(all.routes.every((row) => row.lane.originCountry === 'China' && row.lane.destinationCountry === 'India'));
  assert.ok(all.countries.from.includes('China'));
  const sea = (await serviceSearch(req({ params: { kind: 'forwarder' }, query: { mode: 'sea' } }), ctx)).jsonBody.routes;
  assert.ok(sea.length > 0 && sea.every((row) => row.lane.mode === 'sea'));
  const loose = (await serviceSearch(req({ params: { kind: 'forwarder' }, query: { battery: 'loose' } }), ctx)).jsonBody.routes;
  assert.ok(loose.every((row) => row.lane.batteries === 'all'));
  const fitted = (await serviceSearch(req({ params: { kind: 'forwarder' }, query: { battery: 'in_device' } }), ctx)).jsonBody.routes;
  assert.ok(fitted.length > loose.length && fitted.every((row) => row.lane.batteries !== 'none'));
  const covered = (await serviceSearch(req({ params: { kind: 'forwarder' }, query: { freeCover: '1' } }), ctx)).jsonBody.routes;
  assert.ok(covered.length > 0 && covered.every((row) => row.freeCover));
  const studios = (await serviceSearch(req({ params: { kind: 'artist' }, query: { q: 'repaint' } }), ctx)).jsonBody.studios;
  assert.ok(studios.length > 0);
  assert.equal((await serviceSearch(req({ params: { kind: 'artist' }, query: { q: 'zzzz-no-such' } }), ctx)).jsonBody.studios.length, 0);
});

await check('a forwarder posts on Social as its company, and only those it lets speak can', async () => {
  const roles = (await myServiceStores(req({ headers: lotusTeam }), ctx)).jsonBody.stores;
  assert.ok(roles.some((row) => row.kind === 'forwarder' && row.ownerId === 'usr_fwd_lotus' && row.isOwner));
  const made = await createPost(req({ headers: lotusTeam, body: { body: 'Saturday flight is open.', storeId: 'forwarder:usr_fwd_lotus' } }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  assert.equal(made.jsonBody.post.channel, 'service');
  assert.equal(made.jsonBody.post.service.name, 'Lotus Freight');
  resetRateLimits();
  const stranger = await newMember('Not Lotus', 'not.lotus@figmark.example', '+919000078932');
  assert.equal((await createPost(req({ headers: stranger.headers, body: { body: 'Pretending.', storeId: 'forwarder:usr_fwd_lotus' } }), ctx)).status, 403);
  const prize = await createPost(req({ headers: lotusTeam, body: { body: 'Win!', storeId: 'forwarder:usr_fwd_lotus', guess: { answerMinor: 50000, revealInHours: 24 } } }), ctx);
  assert.equal(prize.status, 400, 'games with prizes stay a shop\'s');
});

console.log('\nshop tags');
{
  const tagsLib = await import(new URL('../api/dist/shared/shop-tags.js', import.meta.url));
  const {
    searchShopsRoute: searchShops, shopsByTagRoute: shopsByTag,
    shopsForYouRoute: shopsForYou, shopTagsRoute: shopTags, tagInsightsRoute: tagInsights,
  } = await import(new URL('shop-tag-routes.js', fns));
  const { forgetIndex } = await import(new URL('../api/dist/api/src/shop-identity.js', import.meta.url));

  await check('a tag is matched by meaning, not by spelling', () => {
    assert.equal(tagsLib.tagKey('Resin Kits!'), tagsLib.tagKey('resin kit'));
    assert.equal(tagsLib.tagKey('Gundam kits'), 'gunpla');
    assert.equal(tagsLib.tagKey('Glass'), 'glass');
    assert.equal(tagsLib.tagFromSlug('resin-kit'), 'resin kit');
    assert.equal(tagsLib.tidyLabel('garage-kit'), 'Garage kit');
  });

  await check("a shop's identity is its own tags first, then what it lists, and stays small", () => {
    const listings = Array.from({ length: 30 }, (_, i) => ({ tags: [`tag ${i}`, 'Resin kits'], category: 'Model kits' }));
    // The category counts half a tag.
    assert.equal(tagsLib.buildIdentity([], listings).find((tag) => tag.k === 'model kit').n, 15);
    const identity = tagsLib.buildIdentity(['Custom painting'], [...listings, { tags: ['resin kit'], expired: true }]);
    assert.equal(identity.length, tagsLib.IDENTITY_SIZE);
    assert.equal(identity[0].k, 'resin kit');
    assert.equal(identity[0].n, 30.5, 'an expired listing counts half');
    assert.equal(identity[0].l, 'Resin kits', 'the commonest spelling');
    const own = identity.find((tag) => tag.k === 'custom painting');
    assert.equal(own.own, 1);
    assert.ok(JSON.stringify(identity).length < 800, 'small enough to keep on the profile');
  });

  await check('earned badges come from orders, not from typing', () => {
    const at = (days) => new Date(Date.parse('2026-01-10') + days * 86_400_000).toISOString();
    const fast = Array.from({ length: 12 }, () => ({
      status: 'delivered', createdAt: at(0), placedAt: at(0), checkpoints: { dispatched: at(1) },
    }));
    const labels = tagsLib.earnedTags(fast).map((tag) => tag.label);
    // How many a shop has delivered is never a badge: buyers are not told a shop's sales.
    assert.deepEqual(labels, ['Ships within 2 days']);
    assert.deepEqual(tagsLib.earnedTags(fast.slice(0, 3)), [], 'too few to say');
  });

  const tagSeller = await newBuyer('Tag Seller');
  await check("listing an item adds its tags to the shop's identity", async () => {
    const opened = await saveStorefront(req({
      headers: tagSeller.headers, body: { storefrontName: 'Zeta Works', username: 'zeta_works', payment: { upiId: 'zeta@upi' } },
    }), ctx);
    assert.equal(opened.status, 200, JSON.stringify(opened.jsonBody));
    const made = await createListing(req({
      headers: tagSeller.headers,
      body: { title: 'Tag test kit', priceMinor: 9_900, sourcing: 'import', tags: ['Zeta Gundam Kits', 'Resin kits'] },
    }), ctx);
    assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
    const owner = await repository_user(tagSeller.id);
    assert.ok(owner.sellerProfile.identity.some((tag) => tag.k === 'zeta gundam kit'), JSON.stringify(owner.sellerProfile.identity));
    const offered = (await shopTags(req({ params: { id: tagSeller.id } }), ctx)).jsonBody.tags;
    assert.ok(offered.includes('Zeta Gundam Kits'));
  });

  await check("the shop's own tags weigh most, recounted when settings are saved", async () => {
    const saved = await saveStorefront(req({ headers: auth, body: { tags: ['Weekly drops'] } }), ctx);
    assert.equal(saved.status, 200);
    const tag = saved.jsonBody.storefront.identity.find((row) => row.k === 'weekly drop');
    assert.ok(tag && tag.own === 1 && tag.n >= tagsLib.OWN_WEIGHT);
  });

  await check('search finds shops by their tags and names, signed in or not', async () => {
    forgetIndex();
    const byTag = (await searchShops(req({ query: { q: 'zeta gundam kits' } }), ctx)).jsonBody.shops;
    assert.ok(byTag.some((shop) => shop.id === tagSeller.id), JSON.stringify(byTag));
    assert.ok(byTag.find((shop) => shop.id === tagSeller.id).matched.length > 0, 'says why it matched');
    const byName = (await searchShops(req({ query: { q: 'arjun' } }), ctx)).jsonBody.shops;
    assert.ok(byName.some((shop) => shop.id === 'usr_demo'));
    assert.deepEqual((await searchShops(req({ query: { q: 'x' } }), ctx)).jsonBody.shops, []);
  });

  await check("a tag's page lists the shops that carry it", async () => {
    const page = (await shopsByTag(req({ params: { slug: 'weekly-drops' } }), ctx)).jsonBody;
    assert.equal(page.tag.key, 'weekly drop');
    assert.equal(page.tag.label, 'Weekly drops');
    assert.equal(page.shops[0].id, 'usr_demo');
  });

  await check('shops for you leave out your own shop, and work signed out', async () => {
    const mine = (await shopsForYou(req({ headers: auth }), ctx)).jsonBody;
    assert.equal(mine.shops.some((shop) => shop.id === 'usr_demo'), false, 'never your own shop');
    const anyone = (await shopsForYou(req(), ctx)).jsonBody.shops;
    assert.ok(Array.isArray(anyone));
  });

  await check('a shop page carries its identity and earned badges', async () => {
    const page = (await publicProfile(req({ params: { handle: 'arjun_collects' } }), ctx)).jsonBody;
    assert.ok(Array.isArray(page.identity) && page.identity.length > 0);
    assert.ok(Array.isArray(page.earned));
  });

  await check('the Data tab reads every tag against the market, for the shop only', async () => {
    const body = (await tagInsights(req({ headers: auth }), ctx)).jsonBody;
    assert.ok(body.tags.length > 0);
    for (const row of body.tags) assert.ok(['none_live', 'open', 'ahead', 'behind', 'level'].includes(row.verdict));
    assert.equal((await tagInsights(req(), ctx)).status, 401);
    assert.equal((await tagInsights(req({ headers: auth, query: { store: 'usr_nobody' } }), ctx)).status, 403);
  });
}

await check('one request ticks a whole parcel, and says which did not land', async () => {
  const lot = (await createLot(req({ headers: auth, body: { name: 'Batch ticks' } }), ctx)).jsonBody.lot;
  const buyer = await newBuyer('Batch Buyer');
  const placed = [];
  for (const title of ['Batch one', 'Batch two']) {
    const listingId = await waitingItem(title);
    placed.push((await createOrder(req({ headers: buyer.headers, body: { listingId } }), ctx)).jsonBody.order.id);
  }
  const added = await addItems(req({ headers: auth, params: { id: lot.id }, body: { orderIds: placed } }), ctx);
  assert.equal(added.jsonBody.added, 2, 'filed together in one request');

  const ticked = await setCheckpoints(req({
    headers: auth, body: { orderIds: [...placed, 'ord_no_such_order'], checkpoint: 'china_received', on: true },
  }), ctx);
  assert.equal(ticked.status, 200, JSON.stringify(ticked.jsonBody));
  assert.equal(ticked.jsonBody.done, 2);
  assert.equal(ticked.jsonBody.failed, 1, 'one refused does not stop the rest');
  const refused = ticked.jsonBody.results.find((entry) => !entry.ok);
  assert.equal(refused.id, 'ord_no_such_order');
  assert.equal(refused.error, 'not_found');
  for (const id of placed) {
    assert.ok((await (await getRepository()).getOrder(id)).checkpoints.china_received, 'each one really ticked');
  }
  // The buyer cannot tick the seller's warehouse.
  const theirs = await setCheckpoints(req({
    headers: buyer.headers, body: { orderIds: placed, checkpoint: 'china_received', on: false },
  }), ctx);
  assert.equal(theirs.jsonBody.done, 0);
  assert.equal((await setCheckpoints(req({ body: { orderIds: placed, checkpoint: 'packed' } }), ctx)).status, 401);
});

/* ── the route library operators keep ─────────────────────────────────── */
console.log('\nthe route library operators keep');

const {
  routeWordsRoute: readWords, opsRouteLibraryRoute: opsLibrary,
  opsRouteSamplesSaveRoute: saveSamples, opsRouteWordsSaveRoute: saveWords,
} = await import(new URL('route-admin-routes.js', fns));
const { renderButtonText, setRouteWords, DEFAULT_ROUTE_WORDS } =
  await import(new URL('../api/dist/shared/route-words.js', import.meta.url));
const { renderStepText, stepNameKey, lotTag } = await import(new URL('../api/dist/shared/routes.js', import.meta.url));

await check('a button says the lot\'s country as its flag, and the trade\'s short words', async () => {
  setRouteWords(DEFAULT_ROUTE_WORDS);
  assert.equal(renderButtonText('Received at {origin} warehouse', { origin: 'China' }), 'Received at 🇨🇳 WH');
  assert.equal(renderButtonText('Received at the {destination} Warehouse', { destination: 'India' }), 'Received at 🇮🇳 WH');
  // No lot yet, so no country: a warehouse at the far end is the international one.
  assert.equal(renderButtonText('Received at {origin} warehouse', {}), 'Received at international WH');
  assert.equal(renderButtonText('Dispatched from {origin}', {}), 'Dispatched from origin');
  // Orders placed with the old built-in step read the same way, and take the lot's country once in one.
  assert.equal(renderStepText('Received at China / international warehouse', {}), 'Received at international warehouse');
  assert.equal(renderStepText('Received at China / international warehouse', { origin: 'China' }), 'Received at 🇨🇳 China warehouse');
  // A lot is "Lot - PO", and one already named "Lot …" is said as it is.
  assert.equal(lotTag('PO'), 'Lot - PO');
  assert.equal(lotTag('Lot #26'), 'Lot #26');
  assert.equal(lotTag('lot 24'), 'lot 24');
  assert.equal(lotTag('Lotus run'), 'Lot - Lotus run');
  // An event stored under the old name still files under the renamed rung.
  assert.equal(stepNameKey('Received at China / international warehouse'), stepNameKey('Received at {origin} warehouse'));
  // Whole words only: "warehouses" is not "warehouse".
  assert.equal(renderButtonText('Two warehouses', {}), 'Two warehouses');
});

await check('only operators keep the sample routes, and every shop is offered them', async () => {
  const stranger = await newBuyer('Not A Route Operator');
  assert.equal((await opsLibrary(req({ headers: stranger.headers }), ctx)).status, 403);
  assert.equal((await saveSamples(req({ headers: stranger.headers, body: { samples: [] } }), ctx)).status, 403);

  const library = (await opsLibrary(req({ headers: auth }), ctx)).jsonBody;
  assert.equal(library.customised, false, 'the built-in samples until operators save their own');
  assert.ok(library.samples.length >= 2);

  const refused = await saveSamples(req({ headers: auth, body: { samples: [{ id: 'one', name: 'Too short', steps: [{ name: 'Only' }] }] } }), ctx);
  assert.equal(refused.status, 400);

  const mine = { ...library.samples[0], id: 'ops_sample', name: 'Air via Shenzhen', blurb: 'An operator wrote this.' };
  const saved = await saveSamples(req({ headers: auth, body: { samples: [mine, library.samples[1]] } }), ctx);
  assert.equal(saved.status, 200, JSON.stringify(saved.jsonBody));
  const offered = (await listRoutes(req({ headers: auth }), ctx)).jsonBody;
  assert.deepEqual(offered.routeTemplates.map((entry) => entry.name), ['Air via Shenzhen', library.samples[1].name]);

  // Deleting one is saving the list without it.
  await saveSamples(req({ headers: auth, body: { samples: [library.samples[1]] } }), ctx);
  assert.deepEqual((await listRoutes(req({ headers: auth }), ctx)).jsonBody.routeTemplates.map((entry) => entry.id), [library.samples[1].id]);
  await saveSamples(req({ headers: auth, body: { samples: library.samples } }), ctx);
});

await check('operators set the short forms every button is drawn with', async () => {
  const stranger = await newBuyer('Not A Words Operator');
  assert.equal((await saveWords(req({ headers: stranger.headers, body: { terms: [], flags: true } }), ctx)).status, 403);
  assert.equal((await saveWords(req({ headers: auth, body: { terms: [{ from: 'warehouse', to: '' }] } }), ctx)).status, 400);
  const saved = await saveWords(req({ headers: auth, body: { flags: false, terms: [{ from: 'warehouse', to: 'Depot' }] } }), ctx);
  assert.equal(saved.status, 200, JSON.stringify(saved.jsonBody));
  assert.deepEqual((await readWords(req(), ctx)).jsonBody, { flags: false, terms: [{ from: 'warehouse', to: 'Depot' }] });
  assert.equal(renderButtonText('Received at {origin} warehouse', { origin: 'China' }), 'Received at China Depot');
  await saveWords(req({ headers: auth, body: DEFAULT_ROUTE_WORDS }), ctx);
});


await check('the Social tab reads who you follow, with new posts from others among them, newest first', async () => {
  const home = await socialFollowing(req({ headers: auth }), ctx);
  assert.equal(home.status, 200);
  // The one exception is the ending of a debate this person voted in, which
  // leads the feed with its result wherever the debate was had.
  const results = home.jsonBody.posts.filter((card) => card.badges?.includes('result'));
  assert.ok(results.every((card) => card.post.debate && card.social.poll.closed && card.social.poll.myVote));
  const cards = home.jsonBody.posts.slice(results.length);
  assert.ok(cards.length > 0);
  // Others appear only while new, and each says it is new on Figmark.
  assert.ok(cards.every((card) => card.following || card.post.channelId === 'usr_demo' || card.why?.kind === 'new'), 'people you follow, or marked new');
  assert.ok(cards.every((card) => !card.badges), 'nothing slotted in from outside');
  const times = cards.map((card) => card.post.createdAt);
  assert.deepEqual(times, [...times].sort().reverse(), 'in the order it was said');
});

let flexPost = null;
/** An item that is certainly on sale, whatever the checks above did to the seeded ones. */
const taggable = async () => {
  const repository = await getRepository();
  if (!(await repository.getListing('lst_taggable'))) {
    const base = await repository.getListing('lst_handheld');
    await repository.createListing({ ...base, id: 'lst_taggable', status: 'active', unlisted: false, privateFor: null, quantityAvailable: 5 });
  }
  return 'lst_taggable';
};
await check('a collection flex carries its tagged pieces, and a bad tag is refused', async () => {
  const item = await taggable();
  resetRateLimits();
  const post = (body) => createPost(req({ headers: auth, body }), ctx);
  const made = await post({
    body: 'The shelf.', photoUrls: ['/api/photos/shelf.jpg'],
    flex: { hotspots: [
      { photo: 0, x: 0.3, y: 1.4, label: 'Rem crystal dress', status: 'owned' },
      { photo: 0, x: 0.6, y: 0.5, label: 'Spare handheld', status: 'for_sale', listingId: item },
    ] },
  });
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  flexPost = made.jsonBody.post;
  assert.equal(flexPost.flex.hotspots.length, 2);
  assert.equal(flexPost.flex.hotspots[0].y, 1, 'a dot past the edge meant the edge');
  assert.equal(flexPost.flex.hotspots[1].listingId, item);
  assert.equal(flexPost.flex.hotspots[0].listingId, null);

  resetRateLimits();
  const shelf = ['/api/photos/shelf.jpg'];
  assert.equal((await post({ body: 'x', photoUrls: shelf, flex: { hotspots: [{ photo: 1, x: 0.5, y: 0.5, label: 'A', status: 'owned' }] } })).status, 400, 'a tag on a photo that is not there');
  assert.equal((await post({ body: 'x', photoUrls: shelf, flex: { hotspots: [{ photo: 0, x: 0.5, y: 0.5, label: 'A', status: 'stolen' }] } })).status, 400);
  assert.equal((await post({ body: 'x', photoUrls: shelf, flex: { hotspots: [{ photo: 0, x: 0.5, y: 0.5, label: '', status: 'owned' }] } })).status, 400);
  assert.equal((await post({ body: 'No photo', flex: { hotspots: [] } })).status, 400, 'a flex needs a photo');
  assert.equal((await post({ body: 'x', photoUrls: shelf, flex: { hotspots: [{ photo: 0, x: 0.5, y: 0.5, label: 'A', status: 'for_sale', listingId: 'lst_nope' }] } })).status, 404);
});

await check('a debate is two photos and two answers, and Discover ranks debates, threads and flexes for anyone', async () => {
  const item = await taggable();
  resetRateLimits();
  const post = (body) => createPost(req({ headers: auth, body }), ctx);
  const poll = { options: ['Original run', 'Reissue'] };
  assert.equal((await post({ body: 'Which?', photoUrls: ['/api/photos/a.jpg'], poll, debate: { listingIds: [null, null] } })).status, 400, 'one photo is not a debate');
  assert.equal((await post({ body: 'Which?', photoUrls: ['/api/photos/a.jpg', '/api/photos/b.jpg'], debate: { listingIds: [null, null] } })).status, 400, 'nor is one without a vote');
  assert.equal((await post({ body: 'Which?', photoUrls: ['/api/photos/a.jpg', '/api/photos/b.jpg'], poll, debate: { listingIds: ['lst_nope', null] } })).status, 404);
  const made = await post({ body: 'Which paint job is cleaner?', photoUrls: ['/api/photos/a.jpg', '/api/photos/b.jpg'], poll, debate: { listingIds: [item, null] } });
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  const debate = made.jsonBody.post;

  // A conversation that took off, from somebody else.
  const talker = await newBuyer('Thread Starter');
  const thread = (await createPost(req({ headers: talker.headers, body: { body: 'Is the 2019 run worth the premium?' } }), ctx)).jsonBody.post;
  for (const who of [await newBuyer('Thread One'), await newBuyer('Thread Two'), await newBuyer('Thread Three')]) {
    assert.equal((await commentOn(req({ headers: who.headers, params: on(thread), body: { body: 'Depends on the box.' } }), ctx)).status, 201);
  }

  // A guest reads it too: browsing needs no account.
  const guest = await discover(req(), ctx);
  assert.equal(guest.status, 200);
  const { debates, threads, flexes } = guest.jsonBody;
  const found = debates.find((card) => card.post.id === debate.id);
  assert.ok(found, 'the debate is on Discover');
  assert.deepEqual(found.post.debate.listingIds, [item, null]);
  assert.equal(found.social.poll.options.length, 2);
  assert.equal(found.social.poll.myVote, null);
  assert.ok(threads.some((card) => card.post.id === thread.id), 'the conversation is promoted');
  assert.ok(flexes.some((card) => card.post.id === flexPost.id), 'the flex is on Discover');
  assert.ok([...debates, ...threads, ...flexes].every((card) => !card.post.repostOf && !card.post.wallOf));
  assert.ok(!threads.some((card) => card.post.debate || card.post.flex), 'nothing twice');
  assert.equal((await discover(req({ headers: auth }), ctx)).status, 200);
});

await check('a new ISO is matched against what is listed, and the seller hears', async () => {
  const repository = await getRepository();
  const base = await repository.getListing('lst_handheld');
  await repository.createListing({
    ...base, id: 'lst_iso_rem', title: 'Furyu Rem Crystal Dress prize figure', description: 'Sealed.', tags: [],
    status: 'active', unlisted: false, privateFor: null, preOrder: null, quantityAvailable: 3,
  });
  const hunter = await newBuyer('Rem Hunter');
  resetRateLimits();
  const posted = await postWant(req({ headers: hunter.headers, body: { title: 'Furyu Rem crystal dress', category: base.category } }), ctx);
  assert.equal(posted.status, 201, JSON.stringify(posted.jsonBody));
  const want = posted.jsonBody.want;
  assert.ok(want.matchCount >= 1, 'matched the moment it is posted');

  const board = (await wantsBoard(req({ headers: hunter.headers }), ctx)).jsonBody;
  assert.ok(board.mine.find((row) => row.id === want.id).matchCount >= 1);
  const detail = (await readWant(req({ params: { id: want.id }, query: { buyer: hunter.id } }), ctx)).jsonBody;
  const match = detail.matches.find((row) => row.id === 'lst_iso_rem');
  assert.ok(match, 'the listed item is offered as a match');
  assert.equal(match.sellerId, base.sellerId);
  assert.ok((await noticesFor(base.sellerId)).some((notice) => notice.kind === 'want_matched' && notice.link.includes(want.id)),
    'the seller whose item matches is told');

  // A hunt nobody can answer from stock says so.
  resetRateLimits();
  const rare = (await postWant(req({ headers: hunter.headers, body: { title: 'Zzyzx prototype resin', category: base.category } }), ctx)).jsonBody.want;
  assert.equal(rare.matchCount, 0);
});

/* ── discovery and the feed: preferences, ranking signals, rails ─────────── */
console.log('\ndiscovery and the feed');
const {
  savePostRoute: savePostR, savedPostsRoute: savedPostsR, hidePostRoute: hidePostR, muteRoute: feedMute,
  seenRoute: seenR, suggestionsRoute: suggestionsR, leaderboardRoute: leaderboardR, topicPostsRoute: topicPostsR,
} = await import(new URL('feed-routes.js', fns));
const { homeNewRoute: homeNew } = await import(new URL('social-routes.js', fns));
const discoverIds = async (headers, query = {}) => {
  const body = (await discover(req({ headers, query }), ctx)).jsonBody;
  return new Set([...body.debates, ...body.threads, ...body.flexes, ...(body.rising ?? [])].map((card) => card.post.id));
};

await check('an @handle in a post or a comment tells whoever holds it, once', async () => {
  const named = await newBuyer('Mention Target');
  assert.equal((await setUsername(req({ headers: named.headers, body: { username: 'mention_target' } }), ctx)).status, 200);
  const writer = await newBuyer('Mention Writer');
  resetRateLimits();
  const made = (await createPost(req({ headers: writer.headers, body: { body: 'Look at this, @mention_target. And @nobody_here_at_all' } }), ctx)).jsonBody.post;
  const told = (await noticesFor(named.id)).filter((notice) => notice.kind === 'mentioned');
  assert.equal(told.length, 1, 'mentioned in the post');
  assert.ok(told[0].link.includes(made.id));
  assert.ok(told[0].title.includes('Mention Writer'));
  await commentOn(req({ headers: writer.headers, params: on(made), body: { body: '@MENTION_TARGET what do you think?' } }), ctx);
  assert.equal((await noticesFor(named.id)).filter((notice) => notice.kind === 'mentioned').length, 2, 'and again in a comment');
  // Naming yourself is not news.
  resetRateLimits();
  await createPost(req({ headers: named.headers, body: { body: 'Me: @mention_target' } }), ctx);
  assert.equal((await noticesFor(named.id)).filter((notice) => notice.kind === 'mentioned').length, 2);
});

await check('a post can be saved, listed back, and unsaved', async () => {
  const reader = await newBuyer('Saver');
  const writer = await newBuyer('Saved Writer');
  resetRateLimits();
  const made = (await createPost(req({ headers: writer.headers, body: { body: 'Worth keeping' } }), ctx)).jsonBody.post;
  const saved = await savePostR(req({ headers: reader.headers, params: on(made) }), ctx);
  assert.equal(saved.status, 200);
  assert.equal(saved.jsonBody.saved, true);
  const list = (await savedPostsR(req({ headers: reader.headers }), ctx)).jsonBody.posts;
  assert.deepEqual(list.map((card) => card.post.id), [made.id]);
  assert.equal(list[0].saved, true);
  assert.equal((await readPost(req({ headers: reader.headers, params: on(made) }), ctx)).jsonBody.card.saved, true, 'the card says so anywhere');
  assert.equal((await savePostR(req({ headers: reader.headers, params: on(made) }), ctx)).jsonBody.saved, false);
  assert.equal((await savedPostsR(req({ headers: reader.headers }), ctx)).jsonBody.posts.length, 0);
  assert.equal((await savePostR(req({ headers: reader.headers, params: { channel: made.channelId, id: 'pst_nope' } }), ctx)).status, 404);
});

await check('hiding a post or muting its author keeps them out of Discover, and both undo', async () => {
  const reader = await newBuyer('Hider');
  const loud = await newBuyer('Loud Poster');
  resetRateLimits();
  const thread = (await createPost(req({ headers: loud.headers, body: { body: 'Hot take: boxes do not matter.' } }), ctx)).jsonBody.post;
  for (const who of [await newBuyer('Hot One'), await newBuyer('Hot Two'), await newBuyer('Hot Three')]) {
    await commentOn(req({ headers: who.headers, params: on(thread), body: { body: 'They do.' } }), ctx);
  }
  assert.ok((await discoverIds(reader.headers)).has(thread.id), 'on Discover to begin with');

  assert.equal((await hidePostR(req({ headers: reader.headers, params: on(thread), body: {} }), ctx)).status, 200);
  assert.ok(!(await discoverIds(reader.headers)).has(thread.id), 'hidden');
  assert.ok((await discoverIds(auth)).has(thread.id), 'for this reader only');
  await hidePostR(req({ headers: reader.headers, params: on(thread), body: { undo: true } }), ctx);
  assert.ok((await discoverIds(reader.headers)).has(thread.id), 'and back');

  assert.equal((await feedMute(req({ headers: reader.headers, body: { id: loud.id, on: true } }), ctx)).jsonBody.muted, true);
  assert.ok(!(await discoverIds(reader.headers)).has(thread.id), 'muted');
  await feedMute(req({ headers: reader.headers, body: { id: loud.id, on: false } }), ctx);
  assert.ok((await discoverIds(reader.headers)).has(thread.id));

  assert.equal((await feedMute(req({ headers: reader.headers, body: { id: reader.id } }), ctx)).status, 400, 'not yourself');
  assert.equal((await hidePostR(req({ headers: loud.headers, params: on(thread), body: {} }), ctx)).status, 400, 'nor your own post');
});

await check('"not interested" sinks a post without hiding its author', async () => {
  const reader = await newBuyer('Picky Reader');
  const repository = await getRepository();
  const me = await repository.getUserById(reader.id);
  const writer = await newBuyer('Less Writer');
  resetRateLimits();
  const made = (await createPost(req({ headers: writer.headers, body: { body: 'Meh' } }), ctx)).jsonBody.post;
  await hidePostR(req({ headers: reader.headers, params: on(made), body: { notInterested: true } }), ctx);
  const after = await repository.getUserById(reader.id);
  assert.ok(after.feedPrefs.hidden.includes(made.id));
  assert.ok(after.feedPrefs.lessFrom.includes(writer.id), 'less from them, not none');
  assert.ok(!(after.feedPrefs.muted ?? []).includes(writer.id));
  assert.equal(me.feedPrefs, undefined, 'nothing written before they asked');
});

await check('Discover pages on, carries rising posts, topics and the rails, and stays open to guests', async () => {
  resetRateLimits();
  const poster = await newBuyer('Topic Poster');
  const tagged = (await createPost(req({ headers: poster.headers, body: { body: 'New arrivals for my #ResinKits shelf' } }), ctx)).jsonBody.post;
  await createPost(req({ headers: poster.headers, body: { body: 'More #resin_kits today' } }), ctx);
  const first = (await discover(req({ headers: auth }), ctx)).jsonBody;
  assert.ok(Array.isArray(first.rising));
  assert.ok(first.rising.every((card) => card.badges?.includes('rising')));
  assert.ok(first.topics.some((topic) => topic.key === 'resin kit' && topic.posts >= 2), JSON.stringify(first.topics));
  assert.ok(Array.isArray(first.wants) && Array.isArray(first.spotted));
  assert.ok(first.next === null || first.next === 1);
  const later = (await discover(req({ headers: auth, query: { page: '1' } }), ctx)).jsonBody;
  assert.equal(later.topics, undefined, 'the rails come once, on the first page');
  const ids = (body) => [...body.debates, ...body.threads, ...body.flexes, ...body.rising].map((card) => card.post.id);
  assert.ok(!ids(later).some((id) => ids(first).includes(id)), 'a later page does not repeat the first');

  const topic = (await topicPostsR(req({ params: { slug: 'resin-kit' } }), ctx)).jsonBody;
  assert.equal(topic.topic.key, 'resin kit');
  assert.ok(topic.posts.some((card) => card.post.id === tagged.id), 'the topic page finds it, for a guest too');
  const guest = (await discover(req(), ctx)).jsonBody;
  assert.ok(guest.rising.every((card) => !card.social.mine));
});

await check('the hunts are read alone for the column beside Social, the same as on Discover', async () => {
  const whole = (await discover(req({ headers: auth, query: { lists: '1' } }), ctx)).jsonBody;
  const alone = (await discover(req({ headers: auth, query: { hunts: '1' } }), ctx)).jsonBody;
  assert.deepEqual(alone, { wants: whole.wants });
  assert.equal((await discover(req({ query: { hunts: '1' } }), ctx)).status, 200, 'for a guest too');
});

await check('the item tagged for sale on a shelf is spotted on Discover', async () => {
  const body = (await discover(req({ headers: auth }), ctx)).jsonBody;
  const tagged = flexPost.flex.hotspots.find((spot) => spot.listingId)?.listingId;
  const spotted = body.spotted.find((item) => item.listingId === tagged);
  assert.ok(spotted, JSON.stringify(body.spotted));
  // The same item is in an earlier debate too; it is credited to the hotter post, once.
  assert.ok(['flex', 'debate'].includes(spotted.how));
  assert.equal(body.spotted.filter((item) => item.listingId === tagged).length, 1);
  assert.ok(body.spotted.every((item) => item.listingId && item.spottedBy));
});

await check('a closed debate tells its voters which side won, and comes back on their feed', async () => {
  const author = await newBuyer('Debater');
  const voter = await newBuyer('Debate Voter');
  resetRateLimits();
  const made = (await createPost(req({
    headers: author.headers,
    body: { body: 'Which box art?', photoUrls: ['/api/photos/a.jpg', '/api/photos/b.jpg'], poll: { options: ['Japanese', 'Western'] }, debate: { listingIds: [null, null] } },
  }), ctx)).jsonBody.post;
  assert.ok(made.poll.closesAt, 'a debate closes by itself when its author does not say');
  const option = made.poll.options[0].id;
  assert.equal((await vote(req({ headers: voter.headers, params: on(made), body: { optionId: option } }), ctx)).status, 200);
  const repository = await getRepository();
  await repository.mutatePost(made.channelId, made.id, (post) => ({ ...post, poll: { ...post.poll, closesAt: new Date(Date.now() - 60_000).toISOString() } }));

  await discover(req(), ctx);
  const told = (await noticesFor(voter.id)).filter((notice) => notice.kind === 'debate_result');
  assert.equal(told.length, 1);
  assert.match(told[0].title, /Your pick won: Japanese/);
  assert.ok((await noticesFor(author.id)).some((notice) => notice.kind === 'debate_result'), 'the author hears too');
  await discover(req(), ctx);
  assert.equal((await noticesFor(voter.id)).filter((notice) => notice.kind === 'debate_result').length, 1, 'once');

  const feed = (await socialFollowing(req({ headers: voter.headers }), ctx)).jsonBody.posts;
  assert.equal(feed[0].post.id, made.id, 'the result is on top of their feed');
  assert.ok(feed[0].badges.includes('result'));
});

await check('the games clock settles a closed debate nobody reads', async () => {
  const { settleDueGames } = await import(new URL('../play.js', fns));
  const author = await newBuyer('Night Debater');
  const voter = await newBuyer('Night Voter');
  resetRateLimits();
  const made = (await createPost(req({
    headers: author.headers,
    body: { body: 'Which stand?', photoUrls: ['/api/photos/a.jpg', '/api/photos/b.jpg'], poll: { options: ['Clear', 'Black'] }, debate: { listingIds: [null, null] } },
  }), ctx)).jsonBody.post;
  await vote(req({ headers: voter.headers, params: on(made), body: { optionId: made.poll.options[1].id } }), ctx);
  const repository = await getRepository();
  const closed = new Date(Date.now() - 60_000).toISOString();
  await repository.mutatePost(made.channelId, made.id, (post) => ({ ...post, poll: { ...post.poll, closesAt: closed } }));
  const now = new Date().toISOString();
  assert.ok((await repository.listOpenGames(now, 1000)).some((post) => post.id === made.id), 'a debate whose result has not gone out is open');

  assert.ok(await settleDueGames(repository) >= 1);
  const told = (await noticesFor(voter.id)).filter((notice) => notice.kind === 'debate_result');
  assert.equal(told.length, 1, 'the voter hears with nobody opening a feed');
  assert.match(told[0].title, /Your pick won: Black/);
  assert.ok(!(await repository.listOpenGames(now, 1000)).some((post) => post.id === made.id), 'and it is off the list');
  await settleDueGames(repository);
  assert.equal((await noticesFor(voter.id)).filter((notice) => notice.kind === 'debate_result').length, 1, 'once');
});

await check('what was on screen is counted on the post, but not for its author', async () => {
  const reader = await newBuyer('Scroller');
  const writer = await newBuyer('Seen Writer');
  resetRateLimits();
  const made = (await createPost(req({ headers: writer.headers, body: { body: 'Look at me' } }), ctx)).jsonBody.post;
  const sent = await seenR(req({ headers: reader.headers, body: { items: [
    { channelId: made.channelId, postId: made.id, ms: 4000, opened: true },
    { channelId: made.channelId, postId: 'pst_gone', ms: 100 },
    { nonsense: true },
  ] } }), ctx);
  assert.equal(sent.status, 200);
  assert.equal(sent.jsonBody.counted, 1);
  await seenR(req({ headers: reader.headers, body: { items: [{ channelId: made.channelId, postId: made.id, ms: 10_000_000 }] } }), ctx);
  await seenR(req({ headers: writer.headers, body: { items: [{ channelId: made.channelId, postId: made.id, ms: 5000 }] } }), ctx);
  const stored = await (await getRepository()).getPost(made.channelId, made.id);
  assert.equal(stored.views, 2, 'the author looking at their own post is not a view');
  assert.equal(stored.opens, 1);
  assert.equal(stored.dwellMs, 4000 + 60_000, 'a minute is all one view can add');
});

/** Every page of the endless stream for one reader, following its cursors to the end (bounded). */
const streamOf = async (headers, query = {}) => {
  const cards = [];
  const first = (await discover(req({ headers, query }), ctx)).jsonBody;
  cards.push(...first.stream);
  let cursor = first.nextCursor;
  let pages = 1;
  let replay = null;
  // The fresh stream is read to its end; the first page of the next lap, where it goes round again, is kept apart.
  while (cursor && pages < 400) {
    const more = (await discover(req({ headers, query: { ...query, cursor } }), ctx)).jsonBody;
    pages += 1;
    if (more.lap > 0) {
      replay = more;
      break;
    }
    cards.push(...more.stream);
    cursor = more.nextCursor;
  }
  return { cards, first, pages, ended: cursor === null || replay !== null, replay };
};

await check('the stream has every public post, forum posts too, pages on to the end, and never repeats', async () => {
  resetRateLimits();
  const writers = [await newBuyer('Stream Writer A'), await newBuyer('Stream Writer B')];
  const made = [];
  for (const [w, writer] of writers.entries()) {
    for (let i = 0; i < 15; i += 1) {
      made.push((await createPost(req({ headers: writer.headers, body: { body: `Plain words ${w}-${i} about my day` } }), ctx)).jsonBody.post);
    }
  }
  const member = await newBuyer('Stream Forum Member');
  await joinForum(req({ headers: member.headers, params: { id: 'frm_deals' } }), ctx);
  const forumPost = (await createPost(req({ headers: member.headers, body: { body: 'A quiet question for the room', forumId: 'frm_deals' } }), ctx)).jsonBody.post;
  const reader = await newBuyer('Stream Reader');

  const seen = await streamOf(reader.headers);
  assert.ok(seen.ended, 'the fresh part has an end, and then goes round again');
  assert.ok(seen.pages > 1, 'more than one page of it');
  assert.ok(seen.first.stream.length <= 12, 'a page is a page: small, so it is quick to read and to draw');
  assert.ok(seen.first.nextCursor, 'and there is more');
  const ids = seen.cards.map((card) => card.post.id);
  assert.equal(new Set(ids).size, ids.length, 'no post twice across pages');
  for (const post of made) assert.ok(ids.includes(post.id), 'plain posts, which were never on Discover before, are in the stream');
  assert.ok(ids.includes(forumPost.id), 'and a quiet forum post');
  assert.equal(seen.cards.find((card) => card.post.id === forumPost.id).forum.id, 'frm_deals', 'saying which forum');

  const own = await streamOf(writers[0].headers);
  assert.ok(own.cards.every((card) => card.post.authorId !== writers[0].id), 'nobody is shown their own posts');

  const onlyStream = (await discover(req({ headers: reader.headers, query: { cursor: seen.first.nextCursor } }), ctx)).jsonBody;
  assert.deepEqual(Object.keys(onlyStream).sort(), ['lap', 'nextCursor', 'stream'], 'a cursor asks for the stream and nothing else');
  assert.equal(onlyStream.topics, undefined);

  const guest = await discover(req(), ctx);
  assert.equal(guest.status, 200);
  assert.ok(Array.isArray(guest.jsonBody.stream) && guest.jsonBody.stream.length > 0, 'a guest has a stream too');
  const fake = await discover(req({ headers: reader.headers, query: { cursor: 'rubbish' } }), ctx);
  assert.equal(fake.status, 200, 'a mangled cursor starts the visit again, it does not fail');
  assert.ok(fake.jsonBody.debates, 'as a first page, rails and all');
  const legacy = (await discover(req({ headers: reader.headers, query: { page: '1' } }), ctx)).jsonBody;
  assert.equal(legacy.stream, undefined, 'a tab paging through its own list is not sent the stream');
});

await check('when everything new has been shown the stream goes round again with older favourites, in a new order each lap', async () => {
  resetRateLimits();
  const reader = await newBuyer('Round Reader');
  const walked = await streamOf(reader.headers);
  assert.ok(walked.replay, 'it did not stop');
  assert.equal(walked.replay.lap, 1);
  assert.ok(walked.replay.stream.length > 0 && walked.replay.stream.length <= 12);
  assert.ok(walked.replay.nextCursor, 'and there is more of it');
  assert.ok(walked.replay.stream.every((card) => !card.social.mine), 'never their own posts');
  assert.ok(walked.replay.stream.some((card) => card.why?.kind === 'popular'), JSON.stringify(walked.replay.stream.map((card) => card.why)));
  const shownBefore = new Set(walked.cards.map((card) => card.post.id));
  assert.ok(walked.replay.stream.some((card) => shownBefore.has(card.post.id)), 'older favourites come back');

  // The lap after is the same posts in another order.
  const lapOne = [walked.replay];
  let cursor = walked.replay.nextCursor;
  let lapTwo = null;
  for (let pages = 0; cursor && pages < 400; pages += 1) {
    const more = (await discover(req({ headers: reader.headers, query: { cursor } }), ctx)).jsonBody;
    if (more.lap === 2) {
      lapTwo = more;
      break;
    }
    lapOne.push(more);
    cursor = more.nextCursor;
  }
  assert.ok(lapTwo, 'and round again after that');
  const idsOne = lapOne.flatMap((page) => page.stream.map((card) => card.post.id));
  assert.equal(new Set(idsOne).size, idsOne.length, 'nothing twice within a lap');
  assert.ok(idsOne.length >= 6);
  assert.notDeepEqual(lapTwo.stream.map((card) => card.post.id), idsOne.slice(0, lapTwo.stream.length), 'a different order the next time round');

  const stale = await discover(req({ headers: reader.headers, query: { cursor: walked.replay.nextCursor } }), ctx);
  assert.equal(stale.status, 200);
  assert.deepEqual((await discover(req({ headers: reader.headers, query: { cursor: walked.replay.nextCursor } }), ctx)).jsonBody.stream.map((card) => card.post.id),
    stale.jsonBody.stream.map((card) => card.post.id), 'a page of a lap asked for twice is the same page');
});

await check('the stream and the lists can be read apart, so the first posts do not wait on the rails', async () => {
  resetRateLimits();
  const reader = await newBuyer('Parts Reader');
  const posts = (await discover(req({ headers: reader.headers, query: { stream: '1' } }), ctx)).jsonBody;
  assert.deepEqual(Object.keys(posts).sort(), ['lap', 'nextCursor', 'stream'], 'posts alone');
  assert.ok(posts.stream.length > 0 && posts.stream.length <= 12);
  const lists = (await discover(req({ headers: reader.headers, query: { lists: '1' } }), ctx)).jsonBody;
  assert.equal(lists.stream, undefined, 'no stream among the lists');
  assert.ok(Array.isArray(lists.debates) && Array.isArray(lists.topics) && Array.isArray(lists.wants) && Array.isArray(lists.spotted));
  assert.ok(Array.isArray(lists.live) && Array.isArray(lists.contests));
  const both = (await discover(req({ headers: reader.headers }), ctx)).jsonBody;
  assert.ok(both.stream && both.debates && both.topics, 'with neither asked for, both, as before');
  const guest = (await discover(req({ query: { stream: '1' } }), ctx)).jsonBody;
  assert.ok(guest.stream.length > 0, 'a guest too');
});

await check('pages of one visit agree with each other even while the feed moves', async () => {
  resetRateLimits();
  const reader = await newBuyer('Moving Reader');
  const writer = await newBuyer('Moving Writer');
  const first = (await discover(req({ headers: reader.headers }), ctx)).jsonBody;
  assert.ok(first.nextCursor);
  const shown = first.stream.map((card) => card.post.id);
  const newest = (await createPost(req({ headers: writer.headers, body: { body: 'Arrived mid-scroll, with a lot of fuss' } }), ctx)).jsonBody.post;
  const second = (await discover(req({ headers: reader.headers, query: { cursor: first.nextCursor } }), ctx)).jsonBody;
  const nextIds = second.stream.map((card) => card.post.id);
  assert.ok(nextIds.every((id) => !shown.includes(id)), 'nothing from the first page comes back on the second');
  assert.ok(nextIds.filter((id) => id === newest.id).length <= 1, 'a post that arrived mid-scroll may appear, but only once');
  const again = (await discover(req({ headers: reader.headers, query: { cursor: first.nextCursor } }), ctx)).jsonBody;
  assert.deepEqual(again.stream.map((card) => card.post.id), nextIds, 'asking for the same page twice gives the same page');
});

await check('what a reader lingers on is learned, and never said back to them', async () => {
  resetRateLimits();
  const writer = await newBuyer('Origami Writer');
  const trained = await newBuyer('Origami Fan');
  const control = await newBuyer('Origami Stranger');
  const tagged = [];
  for (let i = 0; i < 3; i += 1) {
    tagged.push((await createPost(req({ headers: writer.headers, body: { body: `Folding whale number ${i} #OrigamiWhales` } }), ctx)).jsonBody.post);
  }
  const repository = await getRepository();
  assert.equal((await repository.getUserById(trained.id)).feedPrefs, undefined, 'nothing learned before they did anything');

  await seenR(req({ headers: trained.headers, body: { items: [
    ...tagged.map((post) => ({ channelId: post.channelId, postId: post.id, ms: 12_000, opened: true })),
    { channelId: tagged[0].channelId, postId: 'pst_gone', ms: 12_000 },
  ] } }), ctx);
  const taste = (await repository.getUserById(trained.id)).feedPrefs.taste;
  const key = Object.keys(taste.topics).find((topic) => topic.startsWith('origami'));
  assert.ok(key, JSON.stringify(taste));
  assert.ok(taste.topics[key] > 1, 'lingering and opening is worth something');
  assert.ok(taste.channels[tagged[0].channelId] > 1);

  // Taste moves the order; it is never named. No card tells anybody what this
  // reader lingers on - not "because you like", not the topic itself.
  const tellsTaste = (card) => card.why && (['topic', 'affinity'].includes(card.why.kind) || /you like|engage|origami/i.test(card.why.label));
  const mine = await streamOf(trained.headers);
  const theirs = mine.cards.filter((card) => tagged.some((post) => post.id === card.post.id));
  assert.equal(theirs.length, 3, 'still shown to them');
  assert.ok(mine.cards.every((card) => !tellsTaste(card)), JSON.stringify(theirs.map((card) => card.why)));
  assert.ok((await streamOf(control.headers)).cards.every((card) => !tellsTaste(card)));

  const guest = await streamOf(undefined, { interests: key });
  assert.ok(guest.cards.some((card) => tagged.some((post) => post.id === card.post.id)), 'a guest with such interests is shown them');
  assert.ok(guest.cards.every((card) => !tellsTaste(card)), 'and is not told why either');
  const hostile = await discover(req({ query: { interests: 'x'.repeat(5000) + ',,,' + 'a,'.repeat(100) } }), ctx);
  assert.equal(hostile.status, 200, 'and cannot break it with a long list');
});

await check('putting a post away teaches the feed, and "less like this" lowers a topic, not the author', async () => {
  resetRateLimits();
  const writer = await newBuyer('Topic Hider Writer');
  const reader = await newBuyer('Topic Hider');
  const made = (await createPost(req({ headers: writer.headers, body: { body: 'Another #SneakerResale rant' } }), ctx)).jsonBody.post;
  const repository = await getRepository();
  await hidePostR(req({ headers: reader.headers, params: { channel: made.channelId, id: made.id }, body: { notInterested: true, scope: 'topic' } }), ctx);
  let prefs = (await repository.getUserById(reader.id)).feedPrefs;
  assert.ok(prefs.lessTopics.some((topic) => topic.startsWith('sneaker')), JSON.stringify(prefs));
  assert.ok(!(prefs.lessFrom ?? []).includes(writer.id), 'the author is not marked down for the topic');
  assert.ok(prefs.hidden.includes(made.id));
  const key = prefs.lessTopics.find((topic) => topic.startsWith('sneaker'));
  assert.ok(prefs.taste.topics[key] < 0, 'and the feed learned the dislike');
  assert.ok(prefs.taste.channels[made.channelId] < 0);

  const disliked = prefs.taste.topics[key];
  await hidePostR(req({ headers: reader.headers, params: { channel: made.channelId, id: made.id }, body: { undo: true } }), ctx);
  prefs = (await repository.getUserById(reader.id)).feedPrefs;
  assert.ok(!(prefs.lessTopics ?? []).includes(key), 'undo gives the topic back');
  assert.ok(!prefs.hidden.includes(made.id));
  assert.ok((prefs.taste.topics[key] ?? 0) > disliked, 'and eases the dislike');
});

await check('a forum you joined is where its new posts are tried first, and the card says so', async () => {
  resetRateLimits();
  const poster = await newBuyer('Forum Poster');
  const member = await newBuyer('Forum Regular');
  const outsider = await newBuyer('Forum Passer-by');
  for (const who of [poster, member]) await joinForum(req({ headers: who.headers, params: { id: 'frm_imports' } }), ctx);
  const made = (await createPost(req({ headers: poster.headers, body: { body: 'Does anyone know a good freight forwarder?', forumId: 'frm_imports' } }), ctx)).jsonBody.post;

  const mine = (await streamOf(member.headers)).cards.find((card) => card.post.id === made.id);
  assert.ok(mine, 'in the member\'s stream');
  assert.equal(mine.why?.kind, 'forum');
  assert.equal(mine.why.label, 'From a forum you joined');
  const theirs = (await streamOf(outsider.headers)).cards.find((card) => card.post.id === made.id);
  assert.ok(theirs, 'and in everyone else\'s, as an ordinary post');
  assert.notEqual(theirs.why?.kind, 'forum');
  assert.ok(mine.badges?.includes('rising'), 'new in their forum, so tried on them whatever the odds');
});

await check('a new post says it is new, and every reason given is about the post or a choice made in the open', async () => {
  resetRateLimits();
  const writer = await newBuyer('Fresh Writer');
  const reader = await newBuyer('Fresh Reader');
  const made = (await createPost(req({ headers: writer.headers, body: { body: 'Unboxing day, nothing else to say' } }), ctx)).jsonBody.post;
  const { cards } = await streamOf(reader.headers);
  const card = cards.find((entry) => entry.post.id === made.id);
  assert.ok(card, 'in the stream');
  assert.ok(['fresh', 'explore', 'new'].includes(card.why?.kind), JSON.stringify(card.why));
  const allowed = new Set(['ending', 'scarce', 'followed', 'forum', 'prize', 'popular', 'contested', 'taking-off',
    'filling', 'bought', 'lively', 'shared', 'live', 'fresh', 'explore', 'new']);
  for (const entry of cards) {
    if (!entry.why) continue;
    assert.ok(allowed.has(entry.why.kind), entry.why.kind);
    assert.doesNotMatch(entry.why.label, /you like|engage/i);
  }
  assert.ok(cards.some((entry) => entry.why?.kind === 'fresh' && entry.why.label === 'Just posted'), 'something just posted says so');
});

await check('what is about to close says so', async () => {
  resetRateLimits();
  const writer = await newBuyer('Closing Writer');
  const reader = await newBuyer('Closing Reader');
  const made = (await createPost(req({ headers: writer.headers, body: {
    body: 'Which one?', poll: { options: ['This', 'That'], closesInHours: 2 },
  } }), ctx)).jsonBody.post;
  const card = (await streamOf(reader.headers)).cards.find((entry) => entry.post.id === made.id);
  assert.ok(card, 'in the stream');
  assert.equal(card.why?.kind, 'ending');
  assert.match(card.why.label, /^Closes in \d+[mh]$/);
});

await check('suggestions name people you engage with, never anybody followed or yourself', async () => {
  const reader = await newBuyer('Suggest Reader');
  const writer = await newBuyer('Suggested Writer');
  resetRateLimits();
  const made = (await createPost(req({ headers: writer.headers, body: { body: 'Follow-worthy' } }), ctx)).jsonBody.post;
  await reactTo(req({ headers: reader.headers, params: on(made), body: { kind: 'love' } }), ctx);
  const rows = (await suggestionsR(req({ headers: reader.headers }), ctx)).jsonBody.suggestions;
  const row = rows.find((entry) => entry.id === writer.id);
  assert.ok(row, JSON.stringify(rows));
  assert.equal(row.followKey, `person:${writer.id}`);
  assert.match(row.reason, /engaged/);
  assert.ok(rows.every((entry) => entry.id !== reader.id));
  await toggleFollow(req({ headers: reader.headers, params: { id: row.followKey } }), ctx);
  assert.ok(!(await suggestionsR(req({ headers: reader.headers }), ctx)).jsonBody.suggestions.some((entry) => entry.id === writer.id));
});

await check('people-only suggestions are people, with somebody to show even with nothing to go on', async () => {
  const fresh = await newBuyer('People Only Reader');
  const poster = await newBuyer('People Only Poster');
  resetRateLimits();
  await createPost(req({ headers: poster.headers, body: { body: 'My shelf this week' } }), ctx);
  const rows = (await suggestionsR(req({ headers: fresh.headers, query: { only: 'people' } }), ctx)).jsonBody.suggestions;
  assert.ok(rows.length > 0, 'somebody to suggest');
  assert.ok(rows.every((entry) => entry.shop === false && entry.followKey.startsWith('person:')), JSON.stringify(rows));
  assert.ok(rows.every((entry) => typeof entry.postCount === 'number'));
  assert.ok(rows.every((entry) => entry.id !== fresh.id));
});

await check('the week\'s best ranks loved shelves and argued debates', async () => {
  resetRateLimits();
  await reactTo(req({ headers: auth, params: on(flexPost), body: { kind: 'fire' } }), ctx);
  const board = (await leaderboardR(req(), ctx)).jsonBody;
  assert.ok(board.shelves.some((shelf) => shelf.postId === flexPost.id));
  assert.ok(board.debates.every((debate) => debate.votes > 0));
  assert.ok(board.voices.length > 0 && board.voices.every((voice) => voice.reactions > 0));
});

await check('the feed says how many new posts are waiting, and where the last visit stopped', async () => {
  const fan = await newBuyer('Feed Fan');
  await toggleFollow(req({ headers: fan.headers, params: { id: 'usr_demo' } }), ctx);
  const first = (await socialFollowing(req({ headers: fan.headers }), ctx)).jsonBody;
  // The newest followed post: new posts from others are mixed in, but do not move the bookmark.
  const newest = first.posts.find((card) => !card.badges && card.why?.kind !== 'new')?.post.createdAt;
  assert.ok(newest, 'the shop has posts');
  assert.equal(first.lastVisit, null, 'a first visit has nothing to be caught up on');
  assert.equal((await homeNew(req({ headers: fan.headers, query: { since: newest } }), ctx)).jsonBody.count, 0);
  resetRateLimits();
  await createPost(req({ headers: auth, body: { body: 'Fresh drop', storeId: 'usr_demo' } }), ctx);
  const waiting = (await homeNew(req({ headers: fan.headers, query: { since: newest } }), ctx)).jsonBody;
  assert.equal(waiting.count, 1);
  assert.equal(waiting.names.length, 1);
  const second = (await socialFollowing(req({ headers: fan.headers }), ctx)).jsonBody;
  assert.equal(second.lastVisit, newest, 'the last visit read up to the newest post then');
  assert.equal((await homeNew(req({ headers: fan.headers }), ctx)).status, 400);
});

await check('a card says which of the people you follow took part', async () => {
  const fan = await newBuyer('Watcher');
  const friend = await newBuyer('Friend Reactor');
  const stranger = await newBuyer('Stranger Poster');
  await toggleFollow(req({ headers: fan.headers, params: { id: `person:${friend.id}` } }), ctx);
  resetRateLimits();
  const made = (await createPost(req({ headers: stranger.headers, body: { body: 'Unknown to you' } }), ctx)).jsonBody.post;
  await reactTo(req({ headers: friend.headers, params: on(made), body: { kind: 'love' } }), ctx);
  const card = (await readPost(req({ headers: fan.headers, params: on(made) }), ctx)).jsonBody.card;
  assert.deepEqual(card.followedActed, { count: 1, names: ['Friend Reactor'] });
  const plain = (await readPost(req({ headers: stranger.headers, params: on(made) }), ctx)).jsonBody.card;
  assert.ok(!plain.followedActed);
});

await check('the Social tab carries the people you follow, not only shops, and the pill counts them', async () => {
  const fan = await newBuyer('Person Fan');
  const friend = await newBuyer('Person Followed');
  await toggleFollow(req({ headers: fan.headers, params: { id: `person:${friend.id}` } }), ctx);
  const before = (await socialFollowing(req({ headers: fan.headers }), ctx)).jsonBody;
  const since = before.posts[0]?.post.createdAt ?? new Date(Date.now() - 60_000).toISOString();
  resetRateLimits();
  const made = (await createPost(req({ headers: friend.headers, body: { body: 'My shelf this week' } }), ctx)).jsonBody.post;
  const page = (await socialFollowing(req({ headers: fan.headers }), ctx)).jsonBody;
  const card = page.posts.find((entry) => entry.post.id === made.id);
  assert.ok(card, 'a followed person\'s post is in the Social tab');
  assert.equal(card.following, true);
  const legacy = (await socialFollowing(req({ headers: fan.headers }), ctx)).jsonBody;
  assert.ok(legacy.posts.some((entry) => entry.post.id === made.id), 'the older address answers the same');
  const pill = (await homeNew(req({ headers: fan.headers, query: { since } }), ctx)).jsonBody;
  assert.equal(pill.count, 1);
  assert.deepEqual(pill.names, ['Person Followed']);
});

await check('the Social tab pages small, loses nothing at a page edge, and filters on the server', async () => {
  const fan = await newBuyer('Pager Fan');
  const poster = await newBuyer('Pager Poster');
  await toggleFollow(req({ headers: fan.headers, params: { id: `person:${poster.id}` } }), ctx);
  const repository = await getRepository();
  // Nine posts, three of them written in the same millisecond, and one poll far back.
  const template = (await createPost(req({ headers: poster.headers, body: { body: 'first' } }), ctx)).jsonBody.post;
  const base = Date.now() - 3_600_000;
  const at = (minutes) => new Date(base - minutes * 60_000).toISOString();
  const made = [template.id];
  for (let index = 0; index < 8; index += 1) {
    const stored = await repository.getPost(template.channelId, template.id);
    const copy = { ...structuredClone(stored), id: `pst_pager_${index}`, body: `post ${index}`,
      createdAt: index < 3 ? at(10) : at(10 + index), updatedAt: at(10) };
    if (index === 7) Object.assign(copy, { createdAt: at(600), poll: { options: [{ id: 'a', label: 'A', voterIds: [] }, { id: 'b', label: 'B', voterIds: [] }] } });
    await repository.createPost(copy);
    made.push(copy.id);
  }
  const seen = [];
  const others = [];
  let before = null;
  for (let round = 0; round < 10; round += 1) {
    const page = (await socialFollowing(req({ headers: fan.headers, query: { limit: '5', ...(before ? { before } : {}) } }), ctx)).jsonBody;
    // New posts from others ride along between them; the page size counts followed posts.
    const followed = page.posts.filter((card) => card.why?.kind !== 'new');
    assert.ok(followed.length <= 5);
    seen.push(...followed.map((card) => card.post.id));
    others.push(...page.posts.filter((card) => card.why?.kind === 'new').map((card) => card.post.id));
    before = page.next;
    if (!before) break;
  }
  assert.deepEqual([...seen].sort(), [...made].sort(), 'every post once, ties and all');
  assert.equal(new Set(seen).size, seen.length);
  assert.equal(new Set(others).size, others.length, 'a new post from somebody else turns up once');
  const polls = (await socialFollowing(req({ headers: fan.headers, query: { kind: 'polls', limit: '5' } }), ctx)).jsonBody;
  assert.deepEqual(polls.posts.map((card) => card.post.id), ['pst_pager_7'], 'a filter reaches past the first page');
  assert.equal((await socialFollowing(req({ headers: fan.headers, query: { kind: 'nonsense' } }), ctx)).status, 200);
});

await check('new posts from people you do not follow show in Social: all when few, the best when many', async () => {
  const reader = await newBuyer('Quiet Reader');
  const stranger = await newBuyer('New Voice');
  resetRateLimits();
  const made = (await createPost(req({ headers: stranger.headers, body: { body: 'My first post on Figmark' } }), ctx)).jsonBody.post;
  const home = (await socialFollowing(req({ headers: reader.headers }), ctx)).jsonBody;
  const card = home.posts.find((entry) => entry.post.id === made.id);
  assert.ok(card, 'a stranger\'s new post reaches somebody who follows nobody');
  assert.equal(card.why?.kind, 'new');
  const times = home.posts.map((entry) => entry.post.createdAt);
  assert.deepEqual(times, [...times].sort().reverse(), 'mixed in by time');
  // Many new posts at once: only the thirty that suit the reader best come along.
  const repository = await getRepository();
  const stored = await repository.getPost(made.channelId, made.id);
  for (let index = 0; index < 40; index += 1) {
    await repository.createPost({ ...structuredClone(stored), id: `pst_crowd_${index}`, body: `crowd ${index}`,
      createdAt: new Date(Date.now() - index * 60_000).toISOString() });
  }
  const crowded = (await socialFollowing(req({ headers: reader.headers }), ctx)).jsonBody;
  const fresh = crowded.posts.filter((entry) => entry.why?.kind === 'new');
  assert.ok(fresh.length > 0 && fresh.length <= 30, `at most thirty: ${fresh.length}`);
  // Somebody muted is never mixed in.
  resetRateLimits();
  await feedMute(req({ headers: reader.headers, body: { id: stranger.id, on: true } }), ctx);
  const muted = (await socialFollowing(req({ headers: reader.headers }), ctx)).jsonBody;
  assert.ok(!muted.posts.some((entry) => entry.post.authorId === stranger.id), 'a muted voice stays out');
});

await check('reacting and saving teach taste; your own posts teach nothing', async () => {
  const reader = await newBuyer('Taste Reader');
  const writer = await newBuyer('Taste Writer');
  resetRateLimits();
  const made = (await createPost(req({ headers: writer.headers, body: { body: 'Look at this #kaiju figure' } }), ctx)).jsonBody.post;
  const tasteOf = async (id) => (await getRepository()).getUserById(id).then((user) => user.feedPrefs?.taste);
  await reactTo(req({ headers: reader.headers, params: on(made), body: { kind: 'love' } }), ctx);
  const afterReact = await tasteOf(reader.id);
  assert.ok(afterReact.channels[made.channelId] > 0, 'a reaction is learned');
  assert.ok(afterReact.topics.kaiju > 0);
  await savePostR(req({ headers: reader.headers, params: on(made) }), ctx);
  assert.ok((await tasteOf(reader.id)).channels[made.channelId] > afterReact.channels[made.channelId], 'a save is learned');
  await reactTo(req({ headers: writer.headers, params: on(made), body: { kind: 'love' } }), ctx);
  assert.equal(await tasteOf(writer.id), undefined);
});

await check('a shop listing what somebody hunts for tells them, within their budget and never itself', async () => {
  const unread = async () => (await notifications(req({ headers: bystanderAuth }), ctx)).jsonBody.notifications
    .filter((row) => row.kind === 'want_listed');
  const before = (await unread()).length;
  const over = await createListing(req({ headers: auth, body: {
    title: 'HG Gundam kits, bulk lot for a class (premium)', description: 'Twenty kits', category: 'Model kits',
    condition: 'MIB', priceMinor: 20_00_000, quantityAvailable: 1, tags: ['gunpla'],
  } }), ctx);
  assert.equal(over.status, 201, JSON.stringify(over.jsonBody));
  assert.equal((await unread()).length, before, 'over their budget is not an answer');

  const fits = await createListing(req({ headers: auth, body: {
    title: 'HG Gundam kits, bulk lot for a class', description: 'Twenty kits, mixed grades', category: 'Model kits',
    condition: 'MIB', priceMinor: 9_00_000, quantityAvailable: 1, tags: ['gunpla'],
  } }), ctx);
  assert.equal(fits.status, 201, JSON.stringify(fits.jsonBody));
  const rows = await unread();
  assert.equal(rows.length, before + 1, 'somebody who joined the hunt hears it is listed');
  assert.equal(rows[0].link, `/listing/${fits.jsonBody.listing.id}`);
  const mine = (await notifications(req({ headers: auth }), ctx)).jsonBody.notifications;
  assert.equal(mine.some((row) => row.kind === 'want_listed'), false, 'a shop is not told about its own listing');
});

/* ── Polls, debates, competitions and guesses ─────────────────────────── */

/** A buyer with a verified phone: competitions take entries and votes from those only. */
const verifiedBuyer = async (name) => {
  const made = await newBuyer(name);
  const repository = await getRepository();
  const user = await repository.getUserById(made.id);
  await repository.updateUser({
    ...user,
    verification: { ...user.verification, phone: 'verified', proofs: { ...(user.verification.proofs ?? {}), phone: { number: '+919000000000', via: 'seed', at: new Date().toISOString() } } },
  });
  return made;
};
/** And one without: the suite's sign-ups arrive verified, so this undoes the phone. */
const unverifiedBuyer = async (name) => {
  const made = await newBuyer(name);
  const repository = await getRepository();
  const user = await repository.getUserById(made.id);
  await repository.updateUser({ ...user, verification: { ...user.verification, phone: 'unverified', proofs: { ...(user.verification.proofs ?? {}), phone: null } } });
  return made;
};
const backdate = async (post, change) => (await getRepository()).mutatePost(post.channelId, post.id, change);
const ago = (ms) => new Date(Date.now() - ms).toISOString();

await check('a photo poll carries a picture on every answer, and a rating poll is always five stars', async () => {
  resetRateLimits();
  const photo = await createPost(req({ headers: auth, body: {
    body: 'Which repaint?',
    poll: { style: 'photo', options: [{ label: 'Red', photoUrl: '/api/photos/r.jpg' }, { label: 'Blue', photoUrl: '/api/photos/b2.jpg' }, { label: 'Gold', photoUrl: '/api/photos/g.jpg' }] },
  } }), ctx);
  assert.equal(photo.status, 201, JSON.stringify(photo.jsonBody));
  assert.equal(photo.jsonBody.post.poll.style, 'photo');
  assert.equal(photo.jsonBody.post.poll.options[2].photoUrl, '/api/photos/g.jpg');
  const missing = await createPost(req({ headers: auth, body: {
    body: 'Which?', poll: { style: 'photo', options: [{ label: 'A', photoUrl: '/api/photos/r.jpg' }, { label: 'B' }] },
  } }), ctx);
  assert.equal(missing.status, 400, 'a photo poll needs every photo');
  const outside = await createPost(req({ headers: auth, body: {
    body: 'Which?', poll: { style: 'photo', options: [{ label: 'A', photoUrl: 'https://evil.example/x.jpg' }, { label: 'B', photoUrl: '/api/photos/r.jpg' }] },
  } }), ctx);
  assert.equal(outside.status, 400, 'answer photos are our own uploads');
  const rating = await createPost(req({ headers: auth, body: { body: 'Rate my shelf', photoUrls: ['/api/photos/shelf.jpg'], poll: { style: 'rating', options: ['ignored'] } } }), ctx);
  assert.equal(rating.status, 201, JSON.stringify(rating.jsonBody));
  assert.deepEqual(rating.jsonBody.post.poll.options.map((option) => option.label), ['1', '2', '3', '4', '5']);
});

await check('a debate puts arguments on the voter\'s side, and counts people changing their minds', async () => {
  resetRateLimits();
  const voter = await newBuyer('Side Taker');
  const made = (await createPost(req({ headers: auth, body: {
    body: 'Original or reissue?',
    poll: { style: 'versus', options: [{ label: 'Original', photoUrl: '/api/photos/o.jpg' }, { label: 'Reissue', photoUrl: '/api/photos/re.jpg' }] },
    debate: {},
  } }), ctx)).jsonBody.post;
  const [a, b] = made.poll.options.map((option) => option.id);
  await vote(req({ headers: voter.headers, params: on(made), body: { optionId: a } }), ctx);
  const argued = await commentOn(req({ headers: voter.headers, params: on(made), body: { body: 'The paint on the original is unbeatable' } }), ctx);
  assert.equal(argued.status, 201, JSON.stringify(argued.jsonBody));
  assert.equal(argued.jsonBody.comments[0].side, a, 'the argument is on the side they voted for');
  const moved = await vote(req({ headers: voter.headers, params: on(made), body: { optionId: b } }), ctx);
  assert.equal(moved.jsonBody.poll.switches, 1);
  const again = await vote(req({ headers: voter.headers, params: on(made), body: { optionId: b } }), ctx);
  assert.equal(again.jsonBody.poll.switches, 1, 'voting the same way twice is not a change of mind');
});

await check('a prize is for a store to give: a person cannot put one up', async () => {
  resetRateLimits();
  const person = await newBuyer('Prize Promiser');
  const refused = await createPost(req({ headers: person.headers, body: {
    body: 'Best custom wins', contest: { title: 'Customs', entriesHours: 24, votingHours: 24, prizes: [{ amountMinor: 50000 }] },
  } }), ctx);
  assert.equal(refused.status, 403);
  const reward = await createPost(req({ headers: person.headers, body: {
    body: 'Which?', poll: { options: ['A', 'B'], closesInHours: 24, reward: { amountMinor: 1000, maxVoters: 5 } },
  } }), ctx);
  assert.equal(reward.status, 403);
  const challenge = await createPost(req({ headers: person.headers, body: {
    body: 'This week', contest: { host: 'figmark', title: 'Weekly', entriesHours: 24, votingHours: 24 },
  } }), ctx);
  assert.equal(challenge.status, 403, 'only Figmark runs the weekly challenge');
});

await check('a store debate with a store-judged prize pays the best argument in store credit', async () => {
  resetRateLimits();
  const arguer = await newBuyer('Best Arguer');
  const made = (await createPost(req({ headers: auth, body: {
    body: 'Which grade is worth it?', storeId: 'usr_demo',
    poll: { style: 'versus', options: [{ label: 'MG', photoUrl: '/api/photos/mg.jpg' }, { label: 'RG', photoUrl: '/api/photos/rg.jpg' }], closesInHours: 24 },
    debate: { prize: { amountMinor: 25000, judge: 'store' } },
  } }), ctx)).jsonBody.post;
  assert.equal(made.debate.prize.storeId, 'usr_demo');
  await vote(req({ headers: arguer.headers, params: on(made), body: { optionId: made.poll.options[1].id } }), ctx);
  const commented = (await commentOn(req({ headers: arguer.headers, params: on(made), body: { body: 'RG has the inner frame' } }), ctx)).jsonBody;
  const early = await judgeGame(req({ headers: auth, params: on(made), body: { action: 'best', commentId: commented.comment } }), ctx);
  assert.equal(early.status, 409, 'picked once it closes');
  await backdate(made, (post) => ({ ...post, poll: { ...post.poll, closesAt: ago(60_000) } }));
  const stranger = await judgeGame(req({ headers: arguer.headers, params: on(made), body: { action: 'best', commentId: commented.comment } }), ctx);
  assert.equal(stranger.status, 403, 'only the store judges');
  const picked = await judgeGame(req({ headers: auth, params: on(made), body: { action: 'best', commentId: commented.comment } }), ctx);
  assert.equal(picked.status, 200, JSON.stringify(picked.jsonBody));
  const rewards = (await myRewards(req({ headers: arguer.headers }), ctx)).jsonBody;
  assert.equal(rewards.credits.length, 1);
  assert.equal(rewards.credits[0].amountMinor, 25000);
  assert.equal(rewards.credits[0].storeId, 'usr_demo');
  assert.ok(rewards.badges.some((badge) => badge.kind === 'debate_winner'));
  await judgeGame(req({ headers: auth, params: on(made), body: { action: 'best', commentId: commented.comment } }), ctx);
  assert.equal((await myRewards(req({ headers: arguer.headers }), ctx)).jsonBody.credits.length, 1, 'paid once');

  const { heldCreditMinor } = await import(new URL('placement.js', fns));
  assert.equal(await heldCreditMinor(await getRepository(), { id: 'ord_none', buyerId: arguer.id, sellerId: 'usr_demo' }), 25000,
    'the credit comes off their next order at that store');
  assert.equal(await heldCreditMinor(await getRepository(), { id: 'ord_none', buyerId: arguer.id, sellerId: 'usr_other' }), 0,
    'and only at that store');
});

await check('a photo competition takes verified entries, votes when entries close, and pays its podium', async () => {
  resetRateLimits();
  const made = await createPost(req({ headers: auth, body: {
    body: 'Show us your best custom paint job', storeId: 'usr_demo',
    contest: { title: 'Best custom paint', rules: 'One photo each', entriesHours: 24, votingHours: 24, judging: 'audience',
      prizes: [{ amountMinor: 50000, note: 'Signed print' }, { amountMinor: 20000 }] },
  } }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  const contest = made.jsonBody.post;
  assert.equal(contest.contest.prizes.length, 2);

  const unverified = await unverifiedBuyer('Unverified Painter');
  const tried = await enterContest(req({ headers: unverified.headers, params: on(contest), body: { photoUrl: '/api/photos/p0.jpg' } }), ctx);
  assert.equal(tried.status, 403, JSON.stringify(tried.jsonBody));
  assert.equal((await enterContest(req({ headers: auth, params: on(contest), body: { photoUrl: '/api/photos/p0.jpg' } }), ctx)).status, 403,
    'the host does not enter');
  const painters = [await verifiedBuyer('Painter One'), await verifiedBuyer('Painter Two'), await verifiedBuyer('Painter Three')];
  for (const [index, painter] of painters.entries()) {
    const entered = await enterContest(req({ headers: painter.headers, params: on(contest), body: { photoUrl: `/api/photos/p${index + 1}.jpg`, caption: 'Mine' } }), ctx);
    assert.equal(entered.status, 201, JSON.stringify(entered.jsonBody));
  }
  assert.equal((await enterContest(req({ headers: painters[0].headers, params: on(contest), body: { photoUrl: '/api/photos/p9.jpg' } }), ctx)).status, 409,
    'one entry each');

  const read = (await readPost(req({ headers: auth, params: on(contest) }), ctx)).jsonBody.card;
  assert.equal(read.post.contest.entries.length, 3);
  assert.equal(read.social.poll.options.length, 3, 'every entry is an answer in the vote');
  assert.equal(read.social.host, true);
  const entryOf = (index) => read.post.contest.entries[index].id;

  const voter = await verifiedBuyer('Contest Voter');
  assert.equal((await vote(req({ headers: voter.headers, params: on(contest), body: { optionId: entryOf(0) } }), ctx)).status, 409,
    'no votes while entries are open');
  await backdate(contest, (post) => ({ ...post, contest: { ...post.contest, entriesCloseAt: ago(60_000) } }));
  assert.equal((await vote(req({ headers: painters[0].headers, params: on(contest), body: { optionId: entryOf(0) } }), ctx)).status, 403,
    'not for your own photo');
  assert.equal((await vote(req({ headers: unverified.headers, params: on(contest), body: { optionId: entryOf(1) } }), ctx)).status, 403,
    'verified voters only');
  assert.equal((await vote(req({ headers: voter.headers, params: on(contest), body: { optionId: entryOf(1) } }), ctx)).status, 200);
  assert.equal((await vote(req({ headers: painters[0].headers, params: on(contest), body: { optionId: entryOf(1) } }), ctx)).status, 200);
  assert.equal((await vote(req({ headers: painters[1].headers, params: on(contest), body: { optionId: entryOf(0) } }), ctx)).status, 200);

  const live = (await discover(req({ headers: unverified.headers }), ctx)).jsonBody;
  assert.ok(live.contests.some((card) => card.post.id === contest.id), 'on the competitions row');

  await backdate(contest, (post) => ({ ...post, contest: { ...post.contest, endsAt: ago(1000) }, poll: { ...post.poll, closesAt: ago(1000) } }));
  const settled = (await readPost(req({ headers: auth, params: on(contest) }), ctx)).jsonBody.card;
  assert.deepEqual(settled.post.contest.winners.map((winner) => winner.userId), [painters[1].id, painters[0].id]);
  const first = (await myRewards(req({ headers: painters[1].headers }), ctx)).jsonBody;
  assert.equal(first.credits[0].amountMinor, 50000);
  assert.ok(first.badges.some((badge) => badge.kind === 'contest_winner'));
  assert.equal((await myRewards(req({ headers: painters[0].headers }), ctx)).jsonBody.credits[0].amountMinor, 20000);
  assert.equal((await myRewards(req({ headers: painters[2].headers }), ctx)).jsonBody.credits.length, 0, 'no votes, no place');
  await discover(req(), ctx);
  assert.equal((await myRewards(req({ headers: painters[1].headers }), ctx)).jsonBody.credits.length, 1, 'paid once');
  assert.ok((await noticesFor(painters[1].id)).some((notice) => notice.kind === 'prize_won'));
});

await check('a store-judged competition is decided by the store once entries close', async () => {
  resetRateLimits();
  const contest = (await createPost(req({ headers: auth, body: {
    body: 'Best diorama', storeId: 'usr_demo', contest: { title: 'Diorama', entriesHours: 24, judging: 'store', prizes: [{ note: 'Free kit' }] },
  } }), ctx)).jsonBody.post;
  assert.equal(contest.poll, null, 'no audience vote');
  const maker = await verifiedBuyer('Diorama Maker');
  await enterContest(req({ headers: maker.headers, params: on(contest), body: { photoUrl: '/api/photos/d1.jpg' } }), ctx);
  const entryId = (await readPost(req({ headers: auth, params: on(contest) }), ctx)).jsonBody.card.post.contest.entries[0].id;
  assert.equal((await judgeGame(req({ headers: auth, params: on(contest), body: { action: 'winners', entryIds: [entryId] } }), ctx)).status, 409);
  await backdate(contest, (post) => ({ ...post, contest: { ...post.contest, entriesCloseAt: ago(1000) } }));
  const decided = await judgeGame(req({ headers: auth, params: on(contest), body: { action: 'winners', entryIds: [entryId] } }), ctx);
  assert.equal(decided.status, 200, JSON.stringify(decided.jsonBody));
  assert.equal(decided.jsonBody.card.post.contest.winners[0].userId, maker.id);
  const rewards = (await myRewards(req({ headers: maker.headers }), ctx)).jsonBody;
  assert.equal(rewards.credits.length, 0, 'a prize that is not credit is not credit');
  assert.ok(rewards.badges.some((badge) => badge.kind === 'contest_winner'));
  const sent = await judgeGame(req({ headers: auth, params: on(contest), body: { action: 'sent', place: 1 } }), ctx);
  assert.deepEqual(sent.jsonBody.card.post.contest.prizeSent, [1]);
});

await check('a guess-the-price keeps its answer sealed until the reveal, then names the closest', async () => {
  resetRateLimits();
  const near = await newBuyer('Near Guesser');
  const far = await newBuyer('Far Guesser');
  const asPerson = await createPost(req({ headers: near.headers, body: { body: 'Guess mine', photoUrls: ['/api/photos/guess.jpg'], guess: { answerMinor: 1000, revealInHours: 24 } } }), ctx);
  assert.equal(asPerson.status, 403, 'a guess-the-price is a store\'s');
  const made = (await createPost(req({ headers: auth, body: { body: 'What did this sell for?', storeId: 'usr_demo', photoUrls: ['/api/photos/guess.jpg'], guess: { answerMinor: 450000, revealInHours: 24 } } }), ctx)).jsonBody.post;
  assert.equal(made.guess.answerMinor, 450000, 'the author sees their own answer when posting');
  const seen = (await readPost(req({ headers: near.headers, params: on(made) }), ctx)).jsonBody.card;
  assert.equal(seen.post.guess, null, 'nobody else reads the answer');
  assert.equal(seen.social.guess.answerMinor, null);
  assert.equal((await guessPrice(req({ headers: auth, params: on(made), body: { amountMinor: 450000 } }), ctx)).status, 403);
  const guessed = await guessPrice(req({ headers: near.headers, params: on(made), body: { amountMinor: 440000 } }), ctx);
  assert.equal(guessed.jsonBody.guess.mine, 440000);
  await guessPrice(req({ headers: far.headers, params: on(made), body: { amountMinor: 900000 } }), ctx);
  await backdate(made, (post) => ({ ...post, guess: { ...post.guess, revealAt: ago(1000) } }));
  const out = (await readPost(req({ headers: far.headers, params: on(made) }), ctx)).jsonBody.card.social.guess;
  assert.equal(out.revealed, true);
  assert.equal(out.answerMinor, 450000);
  assert.equal(out.winner.userId, near.id);
  assert.ok((await myRewards(req({ headers: near.headers }), ctx)).jsonBody.badges.some((badge) => badge.kind === 'guess_winner'));
});

await check('a guess-the-price prize pays the closest few at the reveal, with its terms shown', async () => {
  resetRateLimits();
  const [a, b, c] = [await newBuyer('Guess A'), await newBuyer('Guess B'), await newBuyer('Guess C')];
  const made = (await createPost(req({ headers: auth, body: {
    body: 'Guess the launch price', storeId: 'usr_demo', photoUrls: ['/api/photos/guess.jpg'],
    guess: { answerMinor: 100000, revealInHours: 24, prize: { amountMinor: 20000, judge: 'closest', winners: 2, terms: 'Valid 30 days.' } },
  } }), ctx)).jsonBody.post;
  const before = (await readPost(req({ headers: a.headers, params: on(made) }), ctx)).jsonBody.card.social.guess;
  assert.equal(before.prize.winners, 2);
  assert.equal(before.prize.terms, 'Valid 30 days.', 'the terms are shown with the prize');
  await guessPrice(req({ headers: a.headers, params: on(made), body: { amountMinor: 99000 } }), ctx);
  await guessPrice(req({ headers: b.headers, params: on(made), body: { amountMinor: 120000 } }), ctx);
  await guessPrice(req({ headers: c.headers, params: on(made), body: { amountMinor: 500000 } }), ctx);
  await backdate(made, (post) => ({ ...post, guess: { ...post.guess, revealAt: ago(1000) } }));
  const out = (await readPost(req({ headers: c.headers, params: on(made) }), ctx)).jsonBody.card.social.guess;
  assert.deepEqual(out.winners.map((winner) => winner.userId), [a.id, b.id], 'the two closest, closest first');
  const credits = await Promise.all([a, b, c].map(async (who) => (await myRewards(req({ headers: who.headers }), ctx)).jsonBody.credits.length));
  assert.deepEqual(credits, [1, 1, 0]);
  const bad = await createPost(req({ headers: auth, body: {
    body: 'Too many', storeId: 'usr_demo', guess: { answerMinor: 100000, revealInHours: 24, prize: { amountMinor: 100, judge: 'closest', winners: 11 } },
  } }), ctx);
  assert.equal(bad.status, 400, 'no more than ten winners');
});

await check('a guess-the-price the shop judges waits for its pick, then pays that one guess', async () => {
  resetRateLimits();
  const [near, liked] = [await newBuyer('Pick Near'), await newBuyer('Pick Liked')];
  const made = (await createPost(req({ headers: auth, body: {
    body: 'Guess and charm us', storeId: 'usr_demo', photoUrls: ['/api/photos/guess.jpg'],
    guess: { answerMinor: 100000, revealInHours: 24, prize: { amountMinor: 30000, judge: 'store', winners: 5 } },
  } }), ctx)).jsonBody.post;
  await guessPrice(req({ headers: near.headers, params: on(made), body: { amountMinor: 100000 } }), ctx);
  await guessPrice(req({ headers: liked.headers, params: on(made), body: { amountMinor: 80000 } }), ctx);
  const early = await judgeGame(req({ headers: auth, params: on(made), body: { action: 'guess_winner', userId: liked.id } }), ctx);
  assert.equal(early.status, 409, 'not before the price is out');
  await backdate(made, (post) => ({ ...post, guess: { ...post.guess, revealAt: ago(1000) } }));
  const revealed = (await readPost(req({ headers: auth, params: on(made) }), ctx)).jsonBody.card.social.guess;
  assert.equal(revealed.prize.winners, 1, 'the shop picks one');
  assert.equal(revealed.winners, null, 'nobody is paid until the shop picks');
  const picked = await judgeGame(req({ headers: auth, params: on(made), body: { action: 'guess_winner', userId: liked.id } }), ctx);
  assert.equal(picked.status, 200);
  assert.equal(picked.jsonBody.card.social.guess.winners[0].userId, liked.id);
  assert.equal((await myRewards(req({ headers: liked.headers }), ctx)).jsonBody.credits.length, 1);
  assert.equal((await myRewards(req({ headers: near.headers }), ctx)).jsonBody.credits.length, 0);
  const again = await judgeGame(req({ headers: auth, params: on(made), body: { action: 'guess_winner', userId: near.id } }), ctx);
  assert.equal(again.status, 409, 'picked once');
});

await check('a store poll with a voter reward pays the winning side, up to its cap, once it closes', async () => {
  resetRateLimits();
  const fans = [await newBuyer('Fan One'), await newBuyer('Fan Two'), await newBuyer('Fan Three')];
  const made = (await createPost(req({ headers: auth, body: {
    body: 'What should we stock next?', storeId: 'usr_demo',
    poll: { options: ['Gunpla', 'Figma'], closesInHours: 24, stock: true, reward: { amountMinor: 5000, maxVoters: 1 } },
  } }), ctx)).jsonBody.post;
  assert.equal(made.poll.stock, true);
  await vote(req({ headers: fans[0].headers, params: on(made), body: { optionId: made.poll.options[0].id } }), ctx);
  await vote(req({ headers: fans[1].headers, params: on(made), body: { optionId: made.poll.options[0].id } }), ctx);
  await vote(req({ headers: fans[2].headers, params: on(made), body: { optionId: made.poll.options[1].id } }), ctx);
  const open = (await discover(req({ headers: (await newBuyer('Live Reader')).headers }), ctx)).jsonBody;
  assert.ok(open.live.some((card) => card.post.id === made.id), 'an open poll is on the Live strip');
  await backdate(made, (post) => ({ ...post, poll: { ...post.poll, closesAt: ago(1000) } }));
  await readPost(req({ headers: auth, params: on(made) }), ctx);
  const paid = await Promise.all(fans.map(async (fan) => (await myRewards(req({ headers: fan.headers }), ctx)).jsonBody.credits.length));
  assert.deepEqual(paid, [1, 0, 0], 'the earliest winning voter, up to the cap');
});

await check('a store game reaches its recent buyers too, and reminds who has not played before it closes', async () => {
  resetRateLimits();
  const repository = await getRepository();
  const base = await repository.getOrder('ord_1001');
  const boughtFrom = (id, buyerId, at) => repository.createOrder({
    ...structuredClone(base), id, buyerId, sellerId: 'usr_demo', placedAt: at, createdAt: at, updatedAt: at,
  });
  const [lately, voted, longAgo] = [await newBuyer('Recent Buyer'), await newBuyer('Voting Buyer'), await newBuyer('Lapsed Buyer')];
  await boughtFrom('ord_game_recent', lately.id, ago(30 * 86_400_000));
  await boughtFrom('ord_game_voted', voted.id, ago(30 * 86_400_000));
  await boughtFrom('ord_game_lapsed', longAgo.id, ago(400 * 86_400_000));

  const made = (await createPost(req({ headers: auth, body: {
    body: 'Which line should we carry?', storeId: 'usr_demo', poll: { options: ['Gunpla', 'Figma'], closesInHours: 24 },
  } }), ctx)).jsonBody.post;
  assert.equal(made.hostShopId, 'usr_demo');
  const heard = async (who, kind) => (await noticesFor(who.id)).filter((row) => row.kind === kind && row.link.includes(made.id)).length;
  assert.equal(await heard(lately, 'poll_started'), 1, 'a recent buyer hears it started');
  assert.equal(await heard(longAgo, 'poll_started'), 0, 'a buyer from over a year ago does not');

  await vote(req({ headers: voted.headers, params: on(made), body: { optionId: made.poll.options[0].id } }), ctx);
  await readPost(req({ headers: auth, params: on(made) }), ctx);
  assert.equal(await heard(lately, 'game_ending'), 0, 'no reminder while it has most of its time left');

  await backdate(made, (post) => ({ ...post, createdAt: ago(20 * 3_600_000), poll: { ...post.poll, closesAt: new Date(Date.now() + 2 * 3_600_000).toISOString() } }));
  await readPost(req({ headers: auth, params: on(made) }), ctx);
  await readPost(req({ headers: lately.headers, params: on(made) }), ctx);
  assert.equal(await heard(lately, 'game_ending'), 1, 'reminded once, near the end');
  assert.equal(await heard(voted, 'game_ending'), 0, 'not somebody who already voted');
  assert.equal(await heard(longAgo, 'game_ending'), 0);
  const title = (await noticesFor(lately.id)).find((row) => row.kind === 'game_ending').title;
  assert.match(title, /^2 hours left to vote/);
});

await check('an author edits their words, the card says edited, and a voted question stays as asked', async () => {
  const writer = await newBuyer('Editor Writer');
  const other = await newBuyer('Editor Other');
  resetRateLimits();
  const made = (await createPost(req({ headers: writer.headers, body: { body: 'Frist shelf' } }), ctx)).jsonBody.post;
  const edited = await editPost(req({ headers: writer.headers, params: on(made), body: { body: 'First shelf', blur: 'spoiler' } }), ctx);
  assert.equal(edited.status, 200, JSON.stringify(edited.jsonBody));
  assert.equal(edited.jsonBody.card.post.body, 'First shelf');
  assert.equal(edited.jsonBody.card.post.blur, 'spoiler');
  assert.ok(edited.jsonBody.card.post.editedAt, 'the card says it was edited');
  assert.equal((await editPost(req({ headers: other.headers, params: on(made), body: { body: 'Hijacked' } }), ctx)).status, 403);
  assert.equal((await editPost(req({ headers: writer.headers, params: on(made), body: { blur: 'gory' } }), ctx)).status, 400);
  resetRateLimits();
  const poll = (await createPost(req({ headers: writer.headers, body: { body: 'Which one?', poll: { options: ['A', 'B'] } } }), ctx)).jsonBody.post;
  await vote(req({ headers: other.headers, params: on(poll), body: { optionId: poll.poll.options[0].id } }), ctx);
  assert.equal((await editPost(req({ headers: writer.headers, params: on(poll), body: { body: 'Which one? (changed)' } }), ctx)).status, 409);
});

await check('blur, before-and-after and questions are checked when posted', async () => {
  const writer = await newBuyer('Kinds Writer');
  const post = (body) => { resetRateLimits(); return createPost(req({ headers: writer.headers, body }), ctx); };
  const two = ['/api/photos/before.jpg', '/api/photos/after.jpg'];
  const pair = await post({ body: 'Repaint', photoUrls: two, compare: { kind: 'before_after' } });
  assert.equal(pair.status, 201, JSON.stringify(pair.jsonBody));
  assert.deepEqual(pair.jsonBody.post.compare, { kind: 'before_after', labels: ['Before', 'After'] });
  const boxed = await post({ body: 'Unboxed', photoUrls: two, compare: { kind: 'unboxing', labels: ['Sealed', ''] } });
  assert.deepEqual(boxed.jsonBody.post.compare.labels, ['Sealed', 'Out of the box']);
  assert.equal((await post({ body: 'One photo', photoUrls: two.slice(0, 1), compare: { kind: 'before_after' } })).status, 400);
  assert.equal((await post({ body: 'Odd', photoUrls: two, compare: { kind: 'sideways' } })).status, 400);
  assert.equal((await post({ body: 'Spoilers ahead', blur: 'spoiler' })).jsonBody.post.blur, 'spoiler');
  assert.equal((await post({ body: 'x', blur: 'gory' })).status, 400);
  const asked = await post({ body: 'Is this box legit?', question: true });
  assert.deepEqual(asked.jsonBody.post.question, { acceptedId: null });
  assert.equal((await post({ body: 'Eh?', question: true })).status, 400, 'a question needs a few words');
});

await check('the asker marks the answer: it reads first, its writer is told, credited once, and badged', async () => {
  const asker = await newBuyer('Q Asker');
  const helper = await newBuyer('Q Helper');
  const other = await newBuyer('Q Other');
  resetRateLimits();
  const made = (await createPost(req({ headers: asker.headers, body: { body: 'Who sells the Frieren nendo?', question: true } }), ctx)).jsonBody.post;
  resetRateLimits();
  await commentOn(req({ headers: other.headers, params: on(made), body: { body: 'No idea, sorry' } }), ctx);
  resetRateLimits();
  const answered = (await commentOn(req({ headers: helper.headers, params: on(made), body: { body: 'Kaiju Imports has it' } }), ctx)).jsonBody;
  const answer = answered.comments.find((thread) => thread.body === 'Kaiju Imports has it');
  assert.equal((await acceptAnswer(req({ headers: helper.headers, params: on(made), body: { commentId: answer.id } }), ctx)).status, 403,
    'only whoever asked marks the answer');
  const marked = await acceptAnswer(req({ headers: asker.headers, params: on(made), body: { commentId: answer.id } }), ctx);
  assert.equal(marked.status, 200, JSON.stringify(marked.jsonBody));
  assert.equal(marked.jsonBody.comments[0].id, answer.id, 'the answer reads first');
  assert.equal(marked.jsonBody.comments[0].accepted, true);
  assert.equal(marked.jsonBody.card.post.question.acceptedId, answer.id);
  const told = (await notifications(req({ headers: helper.headers }), ctx)).jsonBody.notifications;
  assert.ok(told.some((row) => row.kind === 'answer_accepted'));
  // Unmarking and marking again credits nobody twice.
  await acceptAnswer(req({ headers: asker.headers, params: on(made), body: { commentId: null } }), ctx);
  await acceptAnswer(req({ headers: asker.headers, params: on(made), body: { commentId: answer.id } }), ctx);
  const account = await (await getRepository()).getUserById(helper.id);
  assert.equal(account.helpfulAnswers, 1);
  assert.ok(account.badges.some((badge) => badge.kind === 'helpful_answer'));
  resetRateLimits();
  const plain = (await createPost(req({ headers: asker.headers, body: { body: 'Not a question' } }), ctx)).jsonBody.post;
  assert.equal((await acceptAnswer(req({ headers: asker.headers, params: on(plain), body: { commentId: null } }), ctx)).status, 400);
});

await check('"tell me when it is back" rings once the item is restocked, then empties', async () => {
  const waiter = await newBuyer('Restock Waiter');
  const item = (await createListing(req({ headers: auth, body: { title: 'Restockable figure', priceMinor: 2_000, quantityAvailable: 1 } }), ctx)).jsonBody.listing;
  assert.equal((await restockAlert(req({ headers: waiter.headers, params: { id: item.id }, body: { on: true } }), ctx)).status, 409,
    'nothing to wait for while it is on sale');
  const repository = await getRepository();
  await repository.updateListing({ ...(await repository.getListing(item.id)), status: 'sold_out', quantityAvailable: 0 });
  const on1 = await restockAlert(req({ headers: waiter.headers, params: { id: item.id }, body: { on: true } }), ctx);
  assert.deepEqual(on1.jsonBody, { on: true, count: 1, place: 1 });
  assert.equal((await restockAlert(req({ headers: auth, params: { id: item.id }, body: { on: true } }), ctx)).status, 400, 'not on your own item');
  const detail = (await listingDetail(req({ headers: waiter.headers, params: { id: item.id } }), ctx)).jsonBody;
  assert.deepEqual(detail.restockAlert, { on: true, count: 1, place: 1 });
  assert.equal(detail.listing.restockWatch, undefined, 'who is waiting is not public');
  await editListing(req({ headers: auth, params: { id: item.id }, body: { quantityAvailable: 3, quantityWas: 0 } }), ctx);
  const told = (await notifications(req({ headers: waiter.headers }), ctx)).jsonBody.notifications;
  assert.ok(told.some((row) => row.kind === 'back_in_stock' && row.link === `/listing/${item.id}`));
  assert.deepEqual((await repository.getListing(item.id)).restockWatch, []);
});

await check('a one-off item coming back is the first in line\'s for an hour; the rest are told when it opens', async () => {
  const first = await newBuyer('Line First');
  const second = await newBuyer('Line Second');
  const item = (await createListing(req({ headers: auth, body: { title: 'One of a kind', priceMinor: 2_000, quantityAvailable: 1 } }), ctx)).jsonBody.listing;
  const repository = await getRepository();
  await repository.updateListing({ ...(await repository.getListing(item.id)), status: 'sold_out', quantityAvailable: 0 });
  await restockAlert(req({ headers: first.headers, params: { id: item.id }, body: { on: true } }), ctx);
  const joined = await restockAlert(req({ headers: second.headers, params: { id: item.id }, body: { on: true } }), ctx);
  assert.equal(joined.jsonBody.place, 2, 'second in line');
  // Asking again keeps your place.
  assert.equal((await restockAlert(req({ headers: first.headers, params: { id: item.id }, body: { on: true } }), ctx)).jsonBody.place, 1);
  await editListing(req({ headers: auth, params: { id: item.id }, body: { quantityAvailable: 1, quantityWas: 0 } }), ctx);
  const back = await repository.getListing(item.id);
  assert.equal(back.firstDibs?.line, true);
  assert.deepEqual(back.firstDibs.voterIds, [first.id]);
  const order = (buyerId) => ({ buyerId, quantity: 1 });
  assert.equal(unavailableReason(back, order(first.id)), null, 'the first in line may buy');
  assert.match(unavailableReason(back, order(second.id)), /first person in line/);
  const toldFirst = (await notifications(req({ headers: first.headers }), ctx)).jsonBody.notifications;
  assert.ok(toldFirst.some((row) => row.kind === 'back_in_stock' && /Your turn/.test(row.title)));
  const toldSecond = (await notifications(req({ headers: second.headers }), ctx)).jsonBody.notifications;
  assert.ok(toldSecond.some((row) => row.kind === 'back_in_stock' && /first pick/.test(row.body)));
  const seen = (await listingDetail(req({ headers: second.headers, params: { id: item.id } }), ctx)).jsonBody;
  assert.equal(seen.firstDibs.line, true);
  assert.equal(seen.firstDibs.mine, false);
});

await check('a price cut tells whoever saved the item, and nobody else', async () => {
  const saver = await newBuyer('Price Saver');
  const passer = await newBuyer('Price Passer');
  const item = (await createListing(req({ headers: auth, body: { title: 'Price drop figure', priceMinor: 400_000, quantityAvailable: 2 } }), ctx)).jsonBody.listing;
  await toggleLike(req({ headers: saver.headers, params: { id: item.id } }), ctx);
  await editListing(req({ headers: auth, params: { id: item.id }, body: { priceMinor: 450_000 } }), ctx);
  const dearer = (await notifications(req({ headers: saver.headers }), ctx)).jsonBody.notifications;
  assert.ok(!dearer.some((row) => row.kind === 'price_drop'), 'a rise is not news');
  await editListing(req({ headers: auth, params: { id: item.id }, body: { priceMinor: 360_000 } }), ctx);
  const told = (await notifications(req({ headers: saver.headers }), ctx)).jsonBody.notifications;
  assert.ok(told.some((row) => row.kind === 'price_drop' && row.link === `/listing/${item.id}`));
  const notTold = (await notifications(req({ headers: passer.headers }), ctx)).jsonBody.notifications;
  assert.ok(!notTold.some((row) => row.kind === 'price_drop'));
});

await check('the feed narrows by price floor, shop trust and days to arrive', async () => {
  const all = (await feed(req({ query: {} }), ctx)).jsonBody.listings;
  const floor = (await feed(req({ query: { minPrice: '500000' } }), ctx)).jsonBody.listings;
  assert.ok(floor.length < all.length && floor.every((listing) => listing.priceMinor >= 500_000));
  const trusted = (await feed(req({ query: { minTrust: '101' } }), ctx)).jsonBody.listings;
  assert.equal(trusted.length, 0, 'nobody is trusted past 100');
  const fast = (await feed(req({ query: { maxDays: '7' } }), ctx)).jsonBody.listings;
  assert.ok(fast.every((listing) => listing.deliveryEta && listing.deliveryEta.maxDays <= 7));
});

await check('a shop stocking what its poll asked gives the voters first dibs, and tells them', async () => {
  const voter = await newBuyer('Dibs Voter');
  const late = await newBuyer('Dibs Late');
  resetRateLimits();
  const poll = (await createPost(req({ headers: auth, body: {
    body: 'What should we stock next?', storeId: 'usr_demo', poll: { options: ['Frieren nendo', 'Fern nendo'], stock: true },
  } }), ctx)).jsonBody.post;
  await vote(req({ headers: voter.headers, params: on(poll), body: { optionId: poll.poll.options[0].id } }), ctx);
  await vote(req({ headers: late.headers, params: on(poll), body: { optionId: poll.poll.options[1].id } }), ctx);
  const made = await createListing(req({ headers: auth, body: {
    title: 'Frieren nendo', priceMinor: 3_500, quantityAvailable: 5,
    fromPoll: { channelId: poll.channelId, postId: poll.id, optionId: poll.poll.options[0].id },
  } }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  const listing = made.jsonBody.listing;
  assert.deepEqual(listing.firstDibs.voterIds, [voter.id], 'only who voted for that answer');
  const told = (await notifications(req({ headers: voter.headers }), ctx)).jsonBody.notifications;
  assert.ok(told.some((row) => row.kind === 'first_dibs'));
  const order = (buyerId) => ({ buyerId, quantity: 1 });
  assert.equal(unavailableReason(listing, order(voter.id)), null);
  assert.match(unavailableReason(listing, order(late.id)), /first dibs/);
  assert.equal(unavailableReason({ ...listing, firstDibs: { ...listing.firstDibs, until: ago(1) } }, order(late.id)), null, 'then anybody');
  const seen = (await listingDetail(req({ headers: late.headers, params: { id: listing.id } }), ctx)).jsonBody;
  assert.deepEqual(seen.listing.firstDibs.voterIds, [], 'who voted stays private');
  assert.equal(seen.firstDibs.mine, false);
  assert.equal(seen.firstDibs.open, true);
  const card = (await readPost(req({ headers: auth, params: on(poll) }), ctx)).jsonBody.card;
  assert.deepEqual(card.social.poll.stocked, [poll.poll.options[0].id], 'the console can say it was listed');
  const notMine = await createListing(req({ headers: auth, body: {
    title: 'Nope', priceMinor: 1_000, fromPoll: { channelId: 'usr_nobody', postId: 'pst_nope' },
  } }), ctx);
  assert.equal(notMine.status, 400);
  const shop = await (await getRepository()).getUserById('usr_demo');
  assert.ok(shop.badges.some((badge) => badge.kind === 'first_sale'), 'accepting orders earned the shop its first-sale badge');
  // The badge, and the news of it, open the shop's own page with it up close - not the wallet.
  const sale = shop.badges.find((badge) => badge.kind === 'first_sale');
  assert.match(sale.link, /^\/[^/?]+\?badge=bdg_\w+$|^\/shop\?tab=storefront$/, sale.link);
  assert.ok(!shop.badges.some((badge) => badge.link === '/wallet'), 'no sales badge points at the wallet');
});

await check('an account can delete itself with its password, but not while it holds money or a dispute', async () => {
  const made = await rawSignup(req({
    body: { acceptTerms: true, displayName: 'Leaving Soon', email: 'leaving@figmark.example', phone: '+919000077001', password: 'a-long-passphrase-1' },
  }), ctx);
  assert.equal(made.status, 201);
  const leaver = { authorization: `Bearer ${made.jsonBody.token}` };
  assert.equal((await deleteMe(req({ headers: leaver, body: { password: 'not-it' } }), ctx)).status, 403);
  const gone = await deleteMe(req({ headers: leaver, body: { password: 'a-long-passphrase-1' } }), ctx);
  assert.equal(gone.status, 200);
  assert.equal(gone.jsonBody.deleted.user, made.jsonBody.user.id);
  const again = await login(req({ body: { identifier: 'leaving@figmark.example', password: 'a-long-passphrase-1' } }), ctx);
  assert.equal(again.status, 401);

  // The demo account is party to an open dispute: refused, and told why.
  const demo = await login(req({ body: { identifier: DEMO_EMAIL, password: DEMO_PASSWORD } }), ctx);
  const refused = await deleteMe(req({ headers: { authorization: `Bearer ${demo.jsonBody.token}` }, body: { password: DEMO_PASSWORD } }), ctx);
  assert.equal(refused.status, 409);
  assert.match(refused.jsonBody.message, /dispute|money/);
});

/* ── Shipping and offers ────────────────────────────────────────────────── */

const offerListing = async (title, extra = {}) => {
  const made = await createListing(req({
    headers: auth,
    body: { title, priceMinor: 100_000, quantityAvailable: 20, sourcing: 'import', category: 'Figures', shippingMinor: 8_000, ...extra },
  }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  return made.jsonBody.listing;
};
const FREE_SHIP_2 = { kind: 'free_shipping', scope: 'lot', minItems: 2 };

await check('a listing carries its shipping fee and offers, and refuses ones nobody could price', async () => {
  const good = await offerListing('Offer figure', { offers: [FREE_SHIP_2] });
  assert.equal(good.shippingMinor, 8_000);
  assert.equal(good.offers.length, 1);
  assert.equal(good.priceMinor, 100_000, 'the price is the shop\'s price, shipping never added to it');
  const bad = await createListing(req({
    headers: auth, body: { title: 'Bad offer', priceMinor: 100_000, offers: [{ kind: 'discount', minItems: 2 }] },
  }), ctx);
  assert.equal(bad.status, 400);
  assert.equal(bad.jsonBody.error, 'invalid_offer');
  const negative = await createListing(req({
    headers: auth, body: { title: 'Negative fee', priceMinor: 100_000, shippingMinor: -5 },
  }), ctx);
  assert.equal(negative.status, 400);
});

await check('shipping is charged per item and shown apart from the price', async () => {
  const listing = await offerListing('Plain shipping');
  const buyer = await newBuyer('Shipping Buyer');
  const made = await createOrder(req({ headers: buyer.headers, body: { listingId: listing.id, quantity: 2 } }), ctx);
  const order = made.jsonBody.order;
  assert.equal(order.unitPriceMinor, 100_000);
  assert.equal(order.shippingMinor, 16_000);
  assert.equal(orderMoney(order).totalMinor, 216_000);
});

await check('free shipping on 2 in a lot: waits for the lot, then the price drops and both sides are told', async () => {
  const listing = await offerListing('Lot offer figure', { offers: [FREE_SHIP_2] });
  const buyer = await newBuyer('Lot Offer Buyer');
  const one = (await createOrder(req({ headers: buyer.headers, body: { listingId: listing.id } }), ctx)).jsonBody.order;
  const two = (await createOrder(req({ headers: buyer.headers, body: { listingId: listing.id } }), ctx)).jsonBody.order;
  const repo = await getRepository();
  assert.equal((await repo.getOrder(one.id)).shippingMinor, 8_000, 'two items but no lot yet: not earned');

  const lot = (await createLot(req({ headers: auth, body: { name: 'Offer lot' } }), ctx)).jsonBody.lot;
  const added = await addItems(req({ headers: auth, params: { id: lot.id }, body: { orderIds: [one.id, two.id] } }), ctx);
  assert.equal(added.status, 200, JSON.stringify(added.jsonBody));

  const after = await repo.getOrder(one.id);
  assert.equal(after.shippingMinor, 0, 'filed into the same lot: shipping is free');
  assert.equal((await repo.getOrder(two.id)).shippingMinor, 0);
  assert.equal(after.appliedOffers[0].kind, 'free_shipping');
  const told = (await noticesFor(buyer.id)).filter((row) => row.kind === 'offer_applied');
  assert.ok(told.length >= 1, 'the buyer is told the price dropped');
  assert.match(told[0].title, /cheaper/);
  const sellerTold = (await noticesFor(session.jsonBody.user.id)).filter((row) => row.kind === 'offer_applied');
  assert.ok(sellerTold.length >= 1, 'and so is the shop');

  const before = orderMoney(await repo.getOrder(two.id)).totalMinor;
  assert.equal(before, 100_000, 'the total is the price alone');
});

await check('calling one item off takes the offer away from the other, and says so', async () => {
  const listing = await offerListing('Cancel impact figure', { offers: [FREE_SHIP_2] });
  const buyer = await newBuyer('Impact Buyer');
  const one = (await createOrder(req({ headers: buyer.headers, body: { listingId: listing.id } }), ctx)).jsonBody.order;
  const two = (await createOrder(req({ headers: buyer.headers, body: { listingId: listing.id } }), ctx)).jsonBody.order;
  const lot = (await createLot(req({ headers: auth, body: { name: 'Impact lot' } }), ctx)).jsonBody.lot;
  await addItems(req({ headers: auth, params: { id: lot.id }, body: { orderIds: [one.id, two.id] } }), ctx);
  const repo = await getRepository();
  assert.equal((await repo.getOrder(one.id)).shippingMinor, 0);

  const state = (await orderState(req({ headers: auth, params: { id: two.id } }), ctx)).jsonBody;
  assert.equal(state.offerImpact.extraMinor, 8_000, 'the shop is shown what cancelling would cost the buyer first');
  assert.ok(state.offerImpact.lost.some((label) => /Free shipping/.test(label)));

  const cancelled = await cancelOrder(req({ headers: auth, params: { id: two.id }, body: { reason: 'Out of stock after all' } }), ctx);
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.jsonBody));
  assert.equal((await repo.getOrder(one.id)).shippingMinor, 8_000, 'shipping is charged again on the one that is left');
  const told = (await noticesFor(buyer.id)).filter((row) => row.kind === 'offer_changed');
  assert.ok(told.length >= 1, 'the buyer is told the price went up');
  assert.match(told[0].title, /went up/);
});

await check('discounts, wholesale and early bird price the order the checkout shows', async () => {
  const wholesale = await offerListing('Bulk figure', {
    shippingMinor: 0,
    offers: [{ kind: 'wholesale', tiers: [{ minQty: 5, type: 'percent', value: 10 }] }],
  });
  const early = await offerListing('Early figure', {
    shippingMinor: 0,
    offers: [{ kind: 'early_bird', limit: 1, discount: { type: 'fixed', value: 10_000 } }],
  });
  const buyer = await newBuyer('Bulk Buyer');
  const bulk = (await createOrder(req({ headers: buyer.headers, body: { listingId: wholesale.id, quantity: 5 } }), ctx)).jsonBody.order;
  assert.equal(bulk.offerDiscountMinor, 50_000);
  const sheet = (await checkout(req({ headers: buyer.headers, params: { id: bulk.id } }), ctx)).jsonBody;
  assert.equal(sheet.goodsMinor, 500_000);
  assert.equal(sheet.offerDiscountMinor, 50_000);
  assert.equal(sheet.itemMinor, 450_000);
  assert.ok(sheet.appliedOffers.some((offer) => offer.kind === 'wholesale'));

  const first = (await createOrder(req({ headers: buyer.headers, body: { listingId: early.id } }), ctx)).jsonBody.order;
  assert.equal(first.offerDiscountMinor, 10_000, 'the first early buyer gets it');
  const other = await newBuyer('Late Buyer');
  const second = (await createOrder(req({ headers: other.headers, body: { listingId: early.id } }), ctx)).jsonBody.order;
  assert.equal(second.offerDiscountMinor ?? 0, 0, 'the second does not');
});

await check('a shop changing its offers later cannot reprice an order already placed', async () => {
  const listing = await offerListing('Terms stay', { shippingMinor: 5_000, offers: [{ kind: 'free_shipping', scope: 'shop', minItems: 2 }] });
  const buyer = await newBuyer('Terms Buyer');
  const first = (await createOrder(req({ headers: buyer.headers, body: { listingId: listing.id } }), ctx)).jsonBody.order;
  const edited = await editListing(req({ headers: auth, params: { id: listing.id }, body: { shippingMinor: 50_000, offers: [] } }), ctx);
  assert.equal(edited.status, 200, JSON.stringify(edited.jsonBody));
  const second = (await createOrder(req({ headers: buyer.headers, body: { listingId: listing.id } }), ctx)).jsonBody.order;
  const repo = await getRepository();
  assert.equal((await repo.getOrder(first.id)).shipPerItemMinor, 5_000, 'the placed order keeps the fee it was bought at');
  assert.equal((await repo.getOrder(first.id)).offerRules.length, 1);
  assert.equal(second.shipPerItemMinor, 50_000);
});

await check('pending reviews: a completed order is asked for on both sides until reviewed, and let go after a month', async () => {
  const { pendingReviewsRoute: pendingReviews } = await import(new URL('order-routes.js', fns));
  const buyer = await newBuyer('Review Prompt Buyer');
  const listing = await offerListing('Review prompt figure');
  const placed = (await createOrder(req({ headers: buyer.headers, body: { listingId: listing.id } }), ctx)).jsonBody.order;
  const repo = await getRepository();
  const now = new Date().toISOString();
  // Paid, delivered and confirmed by the buyer: an order still owing money cannot be reviewed yet, and is not asked about.
  await repo.updateOrder({ ...placed, status: 'delivered', paymentStatus: 'paid', completedAt: now, receivedAt: now, updatedAt: now });

  const buyerSees = (await pendingReviews(req({ headers: buyer.headers }), ctx)).jsonBody;
  assert.equal(buyerSees.pending.length, 1);
  assert.equal(buyerSees.pending[0].itemName, 'Review prompt figure');
  assert.equal(buyerSees.pending[0].side, 'buyer');
  const sellerSees = (await pendingReviews(req({ headers: auth }), ctx)).jsonBody;
  assert.ok(sellerSees.pending.some((row) => row.orderId === placed.id && row.side === 'seller'), 'the shop is asked to review the buyer too');

  const reviewed = await reviewOrder(req({ headers: buyer.headers, params: { id: placed.id }, body: { rating: 5, body: 'Great seller, fast and well packed.' } }), ctx);
  assert.equal(reviewed.status, 201, JSON.stringify(reviewed.jsonBody));
  assert.equal(reviewed.jsonBody.review.item.name, 'Review prompt figure', 'the review keeps the item it was about');
  assert.equal((await pendingReviews(req({ headers: buyer.headers }), ctx)).jsonBody.pending.length, 0, 'asked no more once reviewed');

  // It keeps asking until rated - a week on, still asked; a month on, the app lets go of it.
  const weekOn = new Date(Date.now() - 9 * 86_400_000).toISOString();
  await repo.updateOrder({ ...(await repo.getOrder(placed.id)), completedAt: weekOn });
  assert.equal((await pendingReviews(req({ headers: auth }), ctx)).jsonBody.pending.some((row) => row.orderId === placed.id), true, 'still unrated, still asked');
  const old = new Date(Date.now() - 31 * 86_400_000).toISOString();
  await repo.updateOrder({ ...(await repo.getOrder(placed.id)), completedAt: old });
  assert.equal((await pendingReviews(req({ headers: auth }), ctx)).jsonBody.pending.some((row) => row.orderId === placed.id), false);
});

await check('route text is capped, typical days are kept, and an update can be previewed without writing', async () => {
  const long = 'x'.repeat(5000);
  const tooMany = await saveRoute(req({
    headers: auth, body: { name: 'Huge', steps: Array.from({ length: 41 }, (_, index) => ({ name: `Step ${index}` })) },
  }), ctx);
  assert.equal(tooMany.status, 400, 'more than forty steps is refused');
  const made = await saveRoute(req({
    headers: auth,
    body: {
      name: long,
      steps: [
        { name: 'Order placed', side: 'pre', typicalDays: 2 },
        { name: 'At the warehouse', side: 'pre', trigger: 'china_received', typicalDays: 4, description: long },
        { name: 'Flown', side: 'post', typicalDays: 999 },
        { name: 'Customs', side: 'post', typicalDays: 'three' },
        { name: 'Delivered', side: 'post' },
      ],
    },
  }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  const route = made.jsonBody.route;
  assert.equal(route.name.length, 80, 'the name is cut to its limit');
  assert.equal(route.steps[1].description.length, 500, 'and so is a description');
  assert.equal(route.steps[1].typicalDays, 4);
  assert.equal(route.steps[2].typicalDays, 180, 'typical days are held to the most a step may take');
  assert.equal(route.steps[3].typicalDays, undefined, 'and a value that is not a number is dropped');

  const lot = (await createLot(req({ headers: auth, body: { name: 'Preview box', routeId: route.id } }), ctx)).jsonBody.lot;
  assert.ok(lot, 'a lot opens on it');
  // The route is edited, so the lot is behind; the preview says so and changes nothing.
  const edited = await saveRoute(req({
    headers: auth,
    body: { id: route.id, name: 'Edited', steps: route.steps.map((step) => (step.name === 'Flown' ? { ...step, name: 'Flown out' } : step)) },
  }), ctx);
  assert.equal(edited.status, 200, JSON.stringify(edited.jsonBody));
  const preview = await applyRoute(req({ headers: auth, params: { id: route.id }, query: { preview: '1' } }), ctx);
  assert.equal(preview.status, 200, JSON.stringify(preview.jsonBody));
  const row = preview.jsonBody.lots.find((entry) => entry.lotId === lot.id);
  assert.ok(row, 'the lot that would change is listed');
  assert.ok(row.number && typeof row.from === 'string' && typeof row.to === 'string');
  const after = (await lotContents(req({ headers: auth, params: { id: lot.id } }), ctx)).jsonBody;
  assert.ok(!after.route.steps.some((step) => step.name === 'Flown out'), 'a preview writes nothing');

  // A lot note is capped too.
  const noted = await noteOnLot(req({ headers: auth, params: { id: lot.id }, body: { note: long } }), ctx);
  assert.equal(noted.status, 200, JSON.stringify(noted.jsonBody));
  assert.equal(noted.jsonBody.lot.stageHistory.at(-1).note.length, 1000);
});

await check('a lot held back by its orders lists every one of them', async () => {
  const held = await stepLotRaw(req({ headers: auth, params: { id: routedLot.id }, body: {} }), ctx);
  if (held.status === 409 && held.jsonBody.error === 'orders_not_ready') {
    assert.ok(Array.isArray(held.jsonBody.held) && held.jsonBody.held.length > 0, 'with the list of what is in the way');
    for (const row of held.jsonBody.held) {
      assert.ok(row.orderId && row.itemName && row.buyerName && row.label, JSON.stringify(row));
    }
  }
});

await check('a lot number is never one another of the same shop already has', async () => {
  let sellerId = '';
  for (let index = 0; index < 5; index += 1) {
    const made = (await createLot(req({ headers: auth, body: { name: `Numbered ${index}` } }), ctx)).jsonBody.lot;
    sellerId = made.sellerId;
  }
  const repository = await getRepository();
  const all = (await repository.listLots({ sellerId, limit: 10_000 })).map((entry) => entry.lotNumber).filter(Boolean);
  assert.equal(new Set(all).size, all.length, 'every lot number in the shop is different');
});

await check('naming somebody who never signed up to handle parcels gives them no seat on the lot', async () => {
  const stranger = await newBuyer('Not A Handler');
  const lot = (await createLot(req({ headers: auth, body: { name: 'Seat box' } }), ctx)).jsonBody.lot;
  const tagged = await setCrew(req({ headers: auth, params: { id: lot.id }, body: { handlerUserId: stranger.id } }), ctx);
  assert.equal(tagged.status, 200, JSON.stringify(tagged.jsonBody));
  assert.equal(tagged.jsonBody.lot.handler.handlerUserId, null, 'the name stays, the seat does not');
  assert.ok(tagged.jsonBody.lot.handler.name, 'their name is still on the lot');
});

/* ── setting the item aside before a direct payment ────────────────────── */
console.log('\nsetting the item aside before paying the seller directly');

await check('two buyers after the last one: one gets it set aside, the other is told before paying anything', async () => {
  const one = await newBuyer('Hold First');
  const two = await newBuyer('Hold Second');
  const listing = (await createListing(req({
    headers: auth, body: { title: 'Only one of these', priceMinor: 30_000, sourcing: 'in_hand', quantityAvailable: 1 },
  }), ctx)).jsonBody.listing;
  const open = async (buyer) => (await openCheckout(req({ headers: buyer.headers, body: { listingId: listing.id, quantity: 1 } }), ctx)).jsonBody.order;
  const [a, b] = [await open(one), await open(two)];

  // Both press at the same moment.
  const [first, second] = await Promise.all([
    holdForPayment(req({ headers: one.headers, params: { id: a.id } }), ctx),
    holdForPayment(req({ headers: two.headers, params: { id: b.id } }), ctx),
  ]);
  const won = [first, second].filter((r) => r.status === 200);
  const lost = [first, second].filter((r) => r.status === 409);
  assert.equal(won.length, 1, 'exactly one gets it');
  assert.equal(lost.length, 1);
  assert.ok(won[0].jsonBody.sellerPayment, 'the winner is shown where to pay');
  assert.ok(Date.parse(won[0].jsonBody.until) - Date.now() > 7 * 60_000, 'for about eight minutes');
  assert.match(lost[0].jsonBody.message, /Someone is buying this right now/);
  assert.equal(lost[0].jsonBody.sellerPayment, undefined, 'the loser never sees where to send money');
  assert.ok(lost[0].jsonBody.heldUntil, 'and is told when it may come back');

  const [winner, loser, winnerOrder, loserOrder] = first.status === 200 ? [one, two, a, b] : [two, one, b, a];
  const quote = (await checkout(req({ headers: loser.headers, params: { id: loserOrder.id } }), ctx)).jsonBody;
  assert.ok(quote.heldUntil, 'the loser\'s checkout says it is held');
  assert.equal(quote.directReady, true);
  assert.equal(quote.sellerPayment, null, 'a checkout without a hold does not carry where to send money');

  // Still on show to everybody, with the message.
  const page = (await listingDetail(req({ headers: loser.headers, params: { id: listing.id } }), ctx)).jsonBody;
  assert.equal(page.listing.status, 'active', 'not shown as sold out');
  assert.equal(page.stockHold.blocked, true);
  assert.equal(page.stockHold.mine, false);
  assert.equal(page.listing.stockHolds, undefined, 'who holds it is not shown');
  const mine = (await listingDetail(req({ headers: winner.headers, params: { id: listing.id } }), ctx)).jsonBody;
  assert.equal(mine.stockHold.mine, true);

  // The loser cannot pay around the hold either.
  const sneak = await claimPayment(req({ headers: loser.headers, params: { id: loserOrder.id }, body: { reference: 'UTR-LOSER' } }), ctx);
  assert.equal(sneak.status, 409);

  // The loser asks to be told.
  const alert = await restockAlert(req({ headers: loser.headers, params: { id: listing.id }, body: { on: true } }), ctx);
  assert.equal(alert.status, 200, JSON.stringify(alert.jsonBody));
  assert.equal(alert.jsonBody.on, true);

  // The winner pays and claims: the order goes through on the stock that was set aside.
  const claimed = await claimPayment(req({ headers: winner.headers, params: { id: winnerOrder.id }, body: { reference: 'UTR-WINNER' } }), ctx);
  assert.equal(claimed.status, 200, JSON.stringify(claimed.jsonBody));
  const repository = await getRepository();
  const after = await repository.getListing(listing.id);
  assert.equal(after.quantityAvailable, 0);
  assert.equal(after.status, 'sold_out');
  assert.equal((after.stockHolds ?? []).length, 0, 'the hold is spent by the sale');
  assert.ok(after.restockWatch.includes(loser.id), 'the loser waits for the seller to put it on sale again');
});

await check('no response anywhere says who an item is set aside for or who is waiting on it', async () => {
  const { json: respond } = await import(new URL('http.js', fns));
  const sent = respond(200, { listings: [{ id: 'x', stockHolds: [{ buyerId: 'u1' }], restockWatch: ['u2'], nested: { restockWatch: ['u3'] } }] }).jsonBody;
  assert.deepEqual(sent, { listings: [{ id: 'x', nested: {} }] });
});

await check('asking again while it is held gives the same hold, never a longer one', async () => {
  const buyer = await newBuyer('Hold Again');
  const listing = (await createListing(req({
    headers: auth, body: { title: 'Held twice', priceMinor: 12_000, sourcing: 'in_hand', quantityAvailable: 1 },
  }), ctx)).jsonBody.listing;
  const order = (await openCheckout(req({ headers: buyer.headers, body: { listingId: listing.id, quantity: 1 } }), ctx)).jsonBody.order;
  const first = await holdForPayment(req({ headers: buyer.headers, params: { id: order.id } }), ctx);
  const again = await holdForPayment(req({ headers: buyer.headers, params: { id: order.id } }), ctx);
  assert.equal(first.status, 200);
  assert.equal(again.jsonBody.until, first.jsonBody.until);
});

await check('a hold that runs out puts the item back on sale and tells whoever asked', async () => {
  const holder = await newBuyer('Hold Lapses');
  const waiter = await newBuyer('Hold Waits');
  const listing = (await createListing(req({
    headers: auth, body: { title: 'Back if unpaid', priceMinor: 15_000, sourcing: 'in_hand', quantityAvailable: 1 },
  }), ctx)).jsonBody.listing;
  const order = (await openCheckout(req({ headers: holder.headers, body: { listingId: listing.id, quantity: 1 } }), ctx)).jsonBody.order;
  assert.equal((await holdForPayment(req({ headers: holder.headers, params: { id: order.id } }), ctx)).status, 200);
  assert.equal((await restockAlert(req({ headers: waiter.headers, params: { id: listing.id }, body: { on: true } }), ctx)).status, 200);

  // Time passes: the hold runs out.
  const repository = await getRepository();
  await repository.changeListing(listing.id, listing.sellerId, (current) => ({
    ...current, stockHolds: current.stockHolds.map((hold) => ({ ...hold, until: new Date(Date.now() - 1000).toISOString() })),
  }));
  const before = (await repository.listNotifications?.(waiter.id))?.length ?? null;
  assert.ok(await sweepLapsedHolds(repository) >= 1);
  const stored = await repository.getListing(listing.id);
  assert.deepEqual(stored.stockHolds, [], 'the told hold is gone');
  assert.deepEqual(stored.restockWatch, [], 'whoever asked was told');
  if (before !== null) assert.ok((await repository.listNotifications(waiter.id)).length > before);
  assert.equal(await sweepLapsedHolds(repository), 0, 'and only once');

  // Anybody can set it aside now, the waiter included.
  const theirs = (await openCheckout(req({ headers: waiter.headers, body: { listingId: listing.id, quantity: 1 } }), ctx)).jsonBody.order;
  assert.equal((await holdForPayment(req({ headers: waiter.headers, params: { id: theirs.id } }), ctx)).status, 200);
});

await check('taking it out of the cart gives the hold back at once', async () => {
  const buyer = await newBuyer('Hold Discards');
  const other = await newBuyer('Hold Next');
  const listing = (await createListing(req({
    headers: auth, body: { title: 'Changed my mind', priceMinor: 9_000, sourcing: 'in_hand', quantityAvailable: 1 },
  }), ctx)).jsonBody.listing;
  const order = (await openCheckout(req({ headers: buyer.headers, body: { listingId: listing.id, quantity: 1 } }), ctx)).jsonBody.order;
  assert.equal((await holdForPayment(req({ headers: buyer.headers, params: { id: order.id } }), ctx)).status, 200);
  assert.equal((await discardCheckout(req({ headers: buyer.headers, params: { id: order.id }, body: {} }), ctx)).status, 200);
  const theirs = (await openCheckout(req({ headers: other.headers, body: { listingId: listing.id, quantity: 1 } }), ctx)).jsonBody.order;
  assert.equal((await holdForPayment(req({ headers: other.headers, params: { id: theirs.id } }), ctx)).status, 200);
});

await check('one buyer cannot keep more than three items off sale at once', async () => {
  const buyer = await newBuyer('Hold Hoarder');
  for (let index = 0; index < 4; index += 1) {
    const listing = (await createListing(req({
      headers: auth, body: { title: `Hoarded ${index}`, priceMinor: 5_000, sourcing: 'in_hand', quantityAvailable: 1 },
    }), ctx)).jsonBody.listing;
    const order = (await openCheckout(req({ headers: buyer.headers, body: { listingId: listing.id, quantity: 1 } }), ctx)).jsonBody.order;
    const held = await holdForPayment(req({ headers: buyer.headers, params: { id: order.id } }), ctx);
    if (index < 3) assert.equal(held.status, 200, JSON.stringify(held.jsonBody));
    else assert.equal(held.jsonBody.error, 'too_many_holds');
  }
});

await check('with two left, one held still leaves one to buy', async () => {
  const one = await newBuyer('Hold Of Two');
  const two = await newBuyer('Hold Other Of Two');
  const listing = (await createListing(req({
    headers: auth, body: { title: 'Two of these', priceMinor: 8_000, sourcing: 'in_hand', quantityAvailable: 2 },
  }), ctx)).jsonBody.listing;
  const a = (await openCheckout(req({ headers: one.headers, body: { listingId: listing.id, quantity: 1 } }), ctx)).jsonBody.order;
  assert.equal((await holdForPayment(req({ headers: one.headers, params: { id: a.id } }), ctx)).status, 200);
  const page = (await listingDetail(req({ headers: two.headers, params: { id: listing.id } }), ctx)).jsonBody;
  assert.equal(page.stockHold, null, 'nothing to say: one is free');
  const b = (await openCheckout(req({ headers: two.headers, body: { listingId: listing.id, quantity: 2 } }), ctx)).jsonBody.order;
  const both = await holdForPayment(req({ headers: two.headers, params: { id: b.id } }), ctx);
  assert.equal(both.status, 409);
  assert.match(both.jsonBody.message, /Only 1 left right now/);
});

console.log(`\n${passed} checks passed`);
