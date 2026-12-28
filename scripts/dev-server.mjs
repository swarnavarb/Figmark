/**
 * Local dev server: serves the built frontend and mounts the compiled API
 * handlers on /api, without needing the Azure Functions Core Tools.
 *
 * Run `npm run build` first, then `node scripts/dev-server.mjs`. For live
 * reload during frontend work use `npm run dev` (Vite) with the Functions host
 * on :7071 instead; this exists so the whole stack can be exercised anywhere,
 * including CI.
 *
 * It starts empty, like a real deployment. `npm run serve -- --fixtures`
 * starts it with the demo accounts, shops and lots from test-fixtures/
 * instead (run `npm run build:fixtures` first): what the QA personas use.
 */
import { createReadStream, readFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const staticRoot = join(root, 'app', 'dist');
// Shared links answer with the built app.html plus their preview tags; read
// it from disk rather than fetching it from this very server.
process.env.FIGMARK_SHELL_FILE ??= join(staticRoot, 'app.html');
const apiRoot = new URL('../api/dist/api/src/functions/', import.meta.url);

if (process.argv.includes('--fixtures')) {
  const { useFixtures } = await import('./fixtures.mjs');
  await useFixtures();
}

const { healthRoute } = await import(new URL('health.js', apiRoot));
const {
  loginRoute, googleAuthRoute, logoutRoute, logoutAllRoute, meRoute, signupRoute, usernameAvailableRoute, resetStartRoute, resetConfirmRoute, deleteMeRoute, changePasswordRoute,
  mfaSetupRoute, mfaEnableRoute, mfaDisableRoute,
} = await import(new URL('auth-routes.js', apiRoot));
const {
  verifyStatusRoute, verifyEmailSendRoute, verifyEmailConfirmRoute, verifyPhoneStartRoute, verifyPhoneNumberRoute,
  verifyEmailChangeRoute, verifyEmailChangeConfirmRoute,
  verifyAadhaarRoute, verifyReviewRoute, verifyBusinessRoute, verifyAadhaarTestRoute, whatsappWebhookRoute,
} = await import(new URL('verify-routes.js', apiRoot));
const {
  feedRoute, listingDetailRoute, createListingRoute, toggleLikeRoute, bumpListingRoute,
  addCommentRoute, reactToCommentRoute, toggleFollowRoute, createOrderRoute, setCheckoutQuantityRoute, detectPiecesRoute, myActivityRoute, myListingsRoute, attentionRoute, forwardersRoute,
  editListingRoute, dealStampRoute, deleteListingRoute, similarListingsRoute, photoSearchRoute, photoSalesRoute, affiliateLinkRoute, openShortLinkRoute, mySavedRoute,
} = await import(new URL('catalog-routes.js', apiRoot));
const { myAffiliateRoute, markAffiliatePaidRoute } = await import(new URL('affiliate-routes.js', apiRoot));
const { restockAlertRoute } = await import(new URL('stock-alert-routes.js', apiRoot));
const { listShopBansRoute, setShopBanRoute } = await import(new URL('ban-routes.js', apiRoot));
const {
  logShareRoute, myInviteRoute, openInviteRoute, growthRoute, growthClaimRoute,
} = await import(new URL('share-routes.js', apiRoot));
const { ogRoute, ogCardRoute, linkPreviewRoute } = await import(new URL('og-routes.js', apiRoot));
const { sitemapRoute } = await import(new URL('sitemap-routes.js', apiRoot));
const {
  myLotsRoute, createLotRoute, lotContentsRoute, assignToLotRoute,
  setTrackingRoute, updateLotDetailsRoute, orderTrackingRoute,
  lotBoardRoute, deleteLotRoute, setCheckpointRoute, setCheckpointsRoute, paymentReminderRoute,
  setCrewRoute,
} = await import(new URL('fulfilment-routes.js', apiRoot));
const { suggestPeopleRoute, addOrderPhotoRoute, updateOrderPhotoRoute } = await import(new URL('crew-routes.js', apiRoot));
const { storefrontRoute, updateStorefrontRoute, storefrontPhotoRoute, regionGuessRoute, myStoresRoute, updateManagersRoute, salesRoute, sellDashboardRoute, orderStatusRoute, shopPulseRoute, payoutsRoute } =
  await import(new URL('seller-routes.js', apiRoot));
const { answerOrdersRoute, batchListingsRoute, listDraftsRoute, saveDraftRoute, deleteDraftRoute } =
  await import(new URL('seller-desk-routes.js', apiRoot));
const { makeTrackLinkRoute, publicTrackingRoute } = await import(new URL('public-track-routes.js', apiRoot));
const {
  channelsRoute, channelThreadRoute, createPostRoute, myPostsRoute, personPostsRoute,
  listForumsRoute, createForumRoute, readPostRoute, reactRoute, reactorsRoute,
  addPostCommentRoute, likeCommentRoute, deletePostCommentRoute, sharePostRoute, voteRoute,
  removePostRoute, trendingRoute, followingRoute, shareableRoute, pinPostRoute, editPostRoute, acceptAnswerRoute, joinForumRoute, socialSearchRoute,
  forumMembersRoute, moderateForumRoute, shopFeedRoute, followsRoute, discoverRoute, homeNewRoute,
  enterContestRoute, guessPriceRoute, judgeRoute, myRewardsRoute, shopGamesRoute, joinSpreadRoute, shopSpreadRoute, allSpreadsRoute,
} = await import(new URL('social-routes.js', apiRoot));
const {
  savePostRoute, savedPostsRoute, hidePostRoute, muteRoute: feedMuteRoute, mutesRoute: feedMutesRoute, seenRoute,
  suggestionsRoute, leaderboardRoute, topicPostsRoute,
} = await import(new URL('feed-routes.js', apiRoot));
const { toggleSavedStoreRoute, savedStoresRoute } = await import(new URL('saved-store-routes.js', apiRoot));
const { proofRoute } = await import(new URL('../api/dist/api/src/functions/proof-routes.js', import.meta.url));
const { inboxRoute, threadRoute, sendMessageRoute, publicProfileRoute, setUsernameRoute, reactToMessageRoute, blockRoute, muteRoute, dealItemsRoute,
  blockedListRoute, unblockRoute, uploadChatPhotoRoute, chatPhotoRoute, deleteMessageRoute, discardChatPhotoRoute } =
  await import(new URL('message-routes.js', apiRoot));
const {
  payRoute, confirmRoute, notReceivedRoute, reviewRoute, unboxingRoute, orderStateRoute, checkoutRoute,
  claimPaymentRoute, holdForPaymentRoute, settleClaimRoute, rejectOrderRoute, closeOrderRoute, payMoreRoute, refundCreditRoute,
  cancelOrderRoute, freedSpotsRoute, slipRefundRoute, discardCheckoutRoute, requestReversalDetailsRoute, confirmReversalDetailsRoute,
  submitReversalRoute, ackReversalRoute, raiseDisputeRoute,
  ackCreditRefundRoute, applyCreditRoute, holdCreditRoute, startRefundRoute, offerMoreCreditRoute, chooseOfferRefundRoute, myRefundsRoute, pendingReviewsRoute, flagDisputeRoute, myDisputesRoute,
} = await import(new URL('order-routes.js', apiRoot));
const {
  wantsBoardRoute, wantPostRoute, wantReadRoute, wantOfferRoute, wantCloseRoute, wantAlsoMeRoute,
} = await import(new URL('want-routes.js', apiRoot));
const {
  dnaViewRoute, dnaOfListingRoute, dnaOfPostRoute, dnaOfWantRoute, dnaTrendingRoute, dnaSearchRoute,
  dnaReviewRoute, dnaFixRoute, dnaMergeRoute, dnaDeleteRoute, dnaManageRoute, dnaSplitRoute, dnaFollowRoute, dnaWantRoute,
} = await import(new URL('dna-routes.js', apiRoot));
const {
  dnaCheckRoute, dnaFocusRoute, dnaConfirmRoute, dnaVoteRoute, dnaReportsRoute, dnaReportResolveRoute, dnaRenameRoute, dnaAskRoute,
  photoDnaListRoute, photoDnaDecideRoute, photoDnaAddRoute,
} = await import(new URL('dna-check-routes.js', apiRoot));
const { pushKeyRoute, pushSubscribeRoute, pushUnsubscribeRoute, pushTestRoute } =
  await import(new URL('push-routes.js', apiRoot));
const { deviceReportRoute, deviceFiguresRoute } = await import(new URL('device-routes.js', apiRoot));
const { opsOverviewRoute } = await import(new URL('overview-routes.js', apiRoot));
const {
  opsActionCentreRoute, opsInboxRoute, opsInboxReadRoute, opsInboxDoneRoute, opsWarningsRoute, opsUserHistoryRoute, opsUserChatsRoute, opsUserChatRoute,
} = await import(new URL('action-centre-routes.js', apiRoot));
const { notificationsRoute, notificationsReadRoute, notificationSettingsRoute, notificationSettingsSaveRoute } =
  await import(new URL('notification-routes.js', apiRoot));
const { preOrderWaitlistRoute, preOrderEditRoute, preOrderDecideRoute, myWaitlistRoute, waitlistRequestsRoute } =
  await import(new URL('preorder-routes.js', apiRoot));
const {
  powerSalesRoute, powerSaleCreateRoute, powerSaleReadRoute, powerSaleStopRoute,
} = await import(new URL('power-sale-routes.js', apiRoot));
const { fillingLotsRoute, dropsRoute, dropRoute, remindRoute } = await import(new URL('showcase-routes.js', apiRoot));
const { insightsRoute, interestRoute, marketRoute } = await import(new URL('insight-routes.js', apiRoot));
const { coachRoute, coachEventsRoute, coachAnswerRoute, coachChatRoute, opsCoachRoute, coachPrefsRoute, coachBenchRoute } = await import(new URL('coach-routes.js', apiRoot));
const { aiScanRoute } = await import(new URL('ai-routes.js', apiRoot));
const {
  searchShopsRoute, shopsByTagRoute, shopsForYouRoute, shopTagsRoute, tagInsightsRoute,
} = await import(new URL('shop-tag-routes.js', apiRoot));
const {
  listProfitTemplatesRoute, saveProfitTemplateRoute, deleteProfitTemplateRoute,
  listSavedCalcsRoute, saveSavedCalcRoute, deleteSavedCalcRoute,
} = await import(new URL('profit-routes.js', apiRoot));
const { costsRoute, saveCostSheetRoute, saveOrderCostsBatchRoute, deepRoute, salesReportRoute, nudgeRoute } = await import(new URL('pro-routes.js', apiRoot));
const { customersRoute, customerRoute, messageGroupRoute, dataOverviewRoute } = await import(new URL('customer-routes.js', apiRoot));
const {
  listRoutesRoute, stepDaysRoute, saveRouteRoute, deleteRouteRoute, applyRouteRoute, closeLotRoute,
  lotCandidatesRoute, addItemsRoute, stepLotRoute, noteOnLotRoute, setLotRouteRoute,
  stepItemRoute, myItemsRoute,
} = await import(new URL('tracking-routes.js', apiRoot));
const {
  listTemplatesRoute, saveTemplateRoute, deleteTemplateRoute,
  uploadRoute, discardUploadRoute, photoRoute, assignOrderToLotRoute,
} = await import(new URL('template-routes.js', apiRoot));
const {
  servicesHubRoute, serviceDirectoryRoute, consignmentsRoute, distributionRoute, distributionDetailRoute,
} = await import(new URL('service-routes.js', apiRoot));
const {
  myServicesRoute, myServiceStoresRoute, rateStoreRoute, storeInsightsRoute, serviceSearchRoute, applyStoreRoute, storeConsoleRoute, saveStoreRoute, storeTeamRoute, storeWorkRoute,
  respondLotRoute, artistActRoute, confirmPieceRoute, storePageRoute, opsDemoStoresRoute, lotForwarderOptionsRoute, bookForwarderRoute,
  orderServicesRoute, setInsuranceRoute, commissionRoute, commissionActRoute, crewLotRoute, opsStoresRoute, opsReviewRoute,
} = await import(new URL('store-routes.js', apiRoot));
const {
  submitRequestRoute, channelRoute, channelPostRoute, channelDeleteRoute, followStoreRoute, myRequestsRoute, assignedRequestsRoute,
  requestRoute, requestActRoute, storeRequestsRoute, paymentLinkRoute, buyPieceRoute, parcelLotsRoute, parcelLotsChangeRoute,
  askQuoteRoute, myQuotesRoute, storeQuotesRoute, quoteRoute, quoteActRoute, sendQuoteRoute,
} = await import(new URL('service-work-routes.js', apiRoot));
const {
  serviceQuestsRoute, serviceClaimRoute, serviceCoachRoute, serviceTipRoute, businessesRoute, crewCoachRoute,
} = await import(new URL('service-growth-routes.js', apiRoot));
const {
  creditRoute, pageReviewsRoute, writePageReviewRoute, tradeReviewsRoute,
  saveReversalDetailsRoute, reversalDetailsRoute, saveProfileRoute, saveAboutRoute,
} = await import(new URL('profile-routes.js', apiRoot));
const {
  openDisputeRoute, readDisputeRoute, replyDisputeRoute, offerDisputeRoute,
  acceptDisputeRoute, withdrawDisputeRoute, escalateDisputeRoute,
  decideDisputeRoute, agreeDisputeRoute, closeOrderDisputeRoute, takeDownDisputeRoute, releaseDisputeRoute, raiseSubjectDisputeRoute,
  communityCasesRoute, decideAppealRoute, communityAvailabilityRoute, communityManagersRoute, communityNoticesRoute, communityStandingRoute, communityTeamRoute,
} = await import(new URL('dispute-routes.js', apiRoot));
const {
  adminUsersRoute, adminUserDetailRoute, adminSuspendRoute, adminDeleteUserRoute,
  adminDeleteResourceRoute, adminPhotoScanRoute, adminPhotoCleanupRoute, adminManagerRoute, adminRightsRoute, adminEmailUsageRoute, adminDisputesRoute,
  adminReassignRoute, adminActionsRoute, adminDecideActionRoute, adminLedgerRoute, adminAuditRoute, adminReviewsRoute, adminBusinessRequestsRoute, adminBusinessRoute, adminBehaviourReviewsRoute, adminBehaviourReviewRoute,
} = await import(new URL('admin-routes.js', apiRoot));
const {
  questMeRoute, questCheckInRoute, questClaimRoute, questRevealRoute, questRepairRoute, collectorRoute,
} = await import(new URL('quest-routes.js', apiRoot));
const {
  boardsListRoute, boardJoinRoute, boardLeaveRoute, boardReadRoute,
} = await import(new URL('board-routes.js', apiRoot));
const {
  publicCollectionRoute, myCollectionRoute, collectionAddRoute, collectionEditRoute,
  collectionRemoveRoute, collectionGroupsRoute,
} = await import(new URL('collection-routes.js', apiRoot));
const { learnRoute, opsLearnRoute, opsLearnSaveRoute, opsLearnResetRoute } = await import(new URL('learn-routes.js', apiRoot));
const { opsSettingsRoute, opsSettingsSaveRoute } = await import(new URL('settings-routes.js', apiRoot));
const {
  pricingRoute, myFeesRoute, payFeesRoute, myProRoute, proStatusRoute, buyProRoute, checkVoucherRoute, redeemVoucherRoute, startTrialRoute,
  listGivenRoute, giveRoute, receivedGiftsRoute, answerGiftRoute, myStoreCreditRoute,
  opsPricingRoute, opsSavePricingRoute, opsVouchersRoute, opsMakeVouchersRoute, opsToggleVoucherRoute, opsEditVoucherRoute, opsGrantProRoute,
  opsFeesRoute, opsRefreshFeesRoute, opsWaiveFeesRoute,
} = await import(new URL('billing-routes.js', apiRoot));
const { cancelAppealRoute, behaviourAppealRoute, opsCancelsRoute, opsCancelDecideRoute } = await import(new URL('cancel-routes.js', apiRoot));
const {
  shopLoyaltyRoute, myLoyaltyRoute, myCardsRoute, saveCardRoute, deleteCardRoute, shopRewardsRoute, useRewardRoute, pickAtCheckoutRoute,
} = await import(new URL('loyalty-routes.js', apiRoot));
const {
  routeWordsRoute, opsRouteLibraryRoute, opsRouteSamplesSaveRoute, opsRouteWordsSaveRoute, opsRouteCommonSaveRoute, opsRouteButtonsSaveRoute,
} = await import(new URL('route-admin-routes.js', apiRoot));
const {
  reportCreateRoute, opsReportsRoute, opsReportResolveRoute, opsPhotoLearningRoute, opsPhotoCorrectRoute, opsPhotoFineRoute, opsListingFixRoute,
} = await import(new URL('report-routes.js', apiRoot));

/**
 * [method, path pattern, handler]. `:name` segments become route params.
 * Mirrors the routes registered with app.http() in the API.
 */
const { exportMineRoute, clientErrorRoute } = await import(new URL('account-routes.js', apiRoot));
const {
  addressesRoute, oneAddressRoute, defaultAddressRoute, orderShipToRoute, shopPlacesRoute, opsPlacesRoute, addressCheckRoute,
  addressAskRoute, shipToRequestRoute, shipToDecideRoute, pinPlaceRoute,
} = await import(new URL('shipping-routes.js', apiRoot));
const { bootstrapRoute } = await import(new URL('bootstrap-routes.js', apiRoot));
const { homeRoute } = await import(new URL('home-routes.js', apiRoot));

const routes = [
  ['GET', '/api/health', healthRoute],
  ['GET', '/api/auth/me', meRoute],
  ['POST', '/api/auth/login', loginRoute],
  ['POST', '/api/auth/reset/start', resetStartRoute],
  ['POST', '/api/auth/reset/confirm', resetConfirmRoute],
  ['POST', '/api/me/delete', deleteMeRoute],
  ['POST', '/api/me/about', saveAboutRoute],
  ['POST', '/api/me/password', changePasswordRoute],
  ['GET', '/api/me/export', exportMineRoute],
  ['GET', '/api/bootstrap', bootstrapRoute],
  ['GET', '/api/home', homeRoute],
  ['POST', '/api/client-errors', clientErrorRoute],
  ['POST', '/api/me/mfa/setup', mfaSetupRoute],
  ['POST', '/api/me/mfa/enable', mfaEnableRoute],
  ['POST', '/api/me/mfa/disable', mfaDisableRoute],
  ['GET', '/api/auth/username/:name', usernameAvailableRoute],
  ['POST', '/api/auth/signup', signupRoute],
  ['POST', '/api/auth/google', googleAuthRoute],
  ['POST', '/api/auth/logout', logoutRoute],
  ['POST', '/api/auth/logout-all', logoutAllRoute],
  ['GET', '/api/verify/status', verifyStatusRoute],
  ['POST', '/api/verify/email/send', verifyEmailSendRoute],
  ['POST', '/api/verify/email/confirm', verifyEmailConfirmRoute],
  ['POST', '/api/verify/email/change', verifyEmailChangeRoute],
  ['POST', '/api/verify/email/change/confirm', verifyEmailChangeConfirmRoute],
  ['POST', '/api/verify/phone/start', verifyPhoneStartRoute],
  ['POST', '/api/verify/phone/number', verifyPhoneNumberRoute],
  ['POST', '/api/verify/aadhaar/test', verifyAadhaarTestRoute],
  ['POST', '/api/verify/aadhaar', verifyAadhaarRoute],
  ['POST', '/api/verify/review', verifyReviewRoute],
  ['POST', '/api/verify/business', verifyBusinessRoute],
  ['GET', '/api/verify/whatsapp/webhook', whatsappWebhookRoute],
  ['POST', '/api/verify/whatsapp/webhook', whatsappWebhookRoute],
  ['GET', '/api/feed', feedRoute],
  ['GET', '/api/forwarders', forwardersRoute],
  ['GET', '/api/me/activity', myActivityRoute],
  ['GET', '/api/me/attention', attentionRoute],
  ['GET', '/api/me/listings', myListingsRoute],
  ['GET', '/api/me/saved', mySavedRoute],
  ['GET', '/api/me/blocked', blockedListRoute],
  ['POST', '/api/me/blocked/:id/unblock', unblockRoute],
  ['GET', '/api/me/shop-bans', listShopBansRoute],
  ['POST', '/api/me/shop-bans', setShopBanRoute],
  ['POST', '/api/orders', createOrderRoute],
  ['POST', '/api/orders/:id/quantity', setCheckoutQuantityRoute],
  ['POST', '/api/pieces/detect', detectPiecesRoute],
  ['POST', '/api/listings', createListingRoute],
  ['GET', '/api/listings/:id', listingDetailRoute],
  ['GET', '/api/listings/:id/similar', similarListingsRoute],
  ['POST', '/api/search/photo', photoSearchRoute],
  ['POST', '/api/search/photo/sales', photoSalesRoute],
  ['POST', '/api/listings/:id/restock-alert', restockAlertRoute],
  ['POST', '/api/listings/:id/affiliate-link', affiliateLinkRoute],
  ['GET', '/api/r/:code', openShortLinkRoute],
  ['GET', '/api/me/affiliate', myAffiliateRoute],
  ['POST', '/api/orders/:id/affiliate-paid', markAffiliatePaidRoute],
  ['POST', '/api/share/log', logShareRoute],
  ['GET', '/api/invite/me', myInviteRoute],
  ['GET', '/api/i/:code', openInviteRoute],
  ['GET', '/api/growth/:ownerId', growthRoute],
  ['POST', '/api/growth/:ownerId/claim', growthClaimRoute],
  ['GET', '/api/og', ogRoute],
  ['GET', '/api/sitemap', sitemapRoute],
  ['GET', '/api/og/card/:kind/:name', ogCardRoute],
  ['GET', '/api/link-preview', linkPreviewRoute],
  ['POST', '/api/listings/:id/like', toggleLikeRoute],
  ['POST', '/api/listings/:id/edit', editListingRoute],
  ['GET', '/api/listings/:id/deal', dealStampRoute],
  ['POST', '/api/listings/:id/delete', deleteListingRoute],
  ['POST', '/api/listings/:id/bump', bumpListingRoute],
  ['POST', '/api/listings/:id/comments', addCommentRoute],
  ['POST', '/api/listings/:id/comments/:commentId/react', reactToCommentRoute],
  ['POST', '/api/sellers/:id/follow', toggleFollowRoute],
  ['GET', '/api/me/lots', myLotsRoute],
  ['GET', '/api/lots/:id/board', lotBoardRoute],
  ['POST', '/api/lots/:id/delete', deleteLotRoute],
  ['POST', '/api/orders/payment-reminder', paymentReminderRoute],
  ['POST', '/api/orders/checkpoints', setCheckpointsRoute],
  ['POST', '/api/orders/:id/checkpoint', setCheckpointRoute],
  ['POST', '/api/orders/:id/photos', addOrderPhotoRoute],
  ['POST', '/api/orders/:id/photos/:photoId', updateOrderPhotoRoute],
  ['GET', '/api/people/suggest', suggestPeopleRoute],
  ['POST', '/api/lots', createLotRoute],
  ['GET', '/api/lots/:id/contents', lotContentsRoute],
  ['POST', '/api/lots/:id/assign', assignToLotRoute],
  ['POST', '/api/lots/:id/tracking', setTrackingRoute],
  ['POST', '/api/lots/:id/details', updateLotDetailsRoute],
  ['GET', '/api/orders/:id', orderTrackingRoute],
  ['GET', '/api/me/storefront', storefrontRoute],
  ['POST', '/api/me/storefront/save', updateStorefrontRoute],
  ['POST', '/api/me/storefront/photo', storefrontPhotoRoute],
  ['GET', '/api/me/region-guess', regionGuessRoute],
  ['GET', '/api/me/sales', salesRoute],
  ['GET', '/api/me/payouts', payoutsRoute],
  ['POST', '/api/orders/:id/track-link', makeTrackLinkRoute],
  ['GET', '/api/track/:token', publicTrackingRoute],
  ['GET', '/api/me/sell/dashboard', sellDashboardRoute],
  ['GET', '/api/me/stores', myStoresRoute],
  ['POST', '/api/me/storefront/orders', orderStatusRoute],
  ['GET', '/api/shops/:id/pulse', shopPulseRoute],
  ['POST', '/api/me/storefront/managers', updateManagersRoute],
  ['GET', '/api/me/posts', myPostsRoute],
  ['GET', '/api/users/:id/posts', personPostsRoute],
  ['GET', '/api/social/channels', channelsRoute],
  ['GET', '/api/social/channels/:id', channelThreadRoute],
  ['POST', '/api/social/posts', createPostRoute],
  ['GET', '/api/social/forums', listForumsRoute],
  ['POST', '/api/social/forums/new', createForumRoute],
  ['POST', '/api/social/forums/:id/join', joinForumRoute],
  ['GET', '/api/social/forums/:id/members', forumMembersRoute],
  ['POST', '/api/social/forums/:id/moderate', moderateForumRoute],
  ['GET', '/api/social/shops/:id/feed', shopFeedRoute],
  ['GET', '/api/social/shops/:id/games', shopGamesRoute],
  ['GET', '/api/social/shops/:id/spread', shopSpreadRoute],
  ['GET', '/api/social/spreads', allSpreadsRoute],
  ['POST', '/api/social/posts/:channel/:id/spread', joinSpreadRoute],
  ['GET', '/api/me/rewards', myRewardsRoute],
  ['GET', '/api/users/:id/follows', followsRoute],
  ['GET', '/api/social/search', socialSearchRoute],
  ['GET', '/api/social/trending', trendingRoute],
  ['GET', '/api/social/following', followingRoute],
  ['GET', '/api/social/home/new', homeNewRoute],
  ['POST', '/api/social/posts/:channel/:id/save', savePostRoute],
  ['POST', '/api/social/posts/:channel/:id/hide', hidePostRoute],
  ['GET', '/api/social/saved', savedPostsRoute],
  ['GET', '/api/me/saved-stores', savedStoresRoute],
  ['POST', '/api/me/saved-stores/:kind/:ownerId', toggleSavedStoreRoute],
  ['POST', '/api/social/mute', feedMuteRoute],
  ['GET', '/api/social/mutes', feedMutesRoute],
  ['POST', '/api/social/seen', seenRoute],
  ['GET', '/api/social/suggestions', suggestionsRoute],
  ['GET', '/api/social/leaderboard', leaderboardRoute],
  ['GET', '/api/social/topics/:slug', topicPostsRoute],
  ['GET', '/api/social/discover', discoverRoute],
  ['GET', '/api/social/shareable', shareableRoute],
  ['GET', '/api/social/posts/:channel/:id', readPostRoute],
  ['POST', '/api/social/posts/:channel/:id/react', reactRoute],
  ['GET', '/api/social/posts/:channel/:id/reactions', reactorsRoute],
  ['POST', '/api/social/posts/:channel/:id/comments', addPostCommentRoute],
  ['POST', '/api/social/posts/:channel/:id/comments/:comment/like', likeCommentRoute],
  ['POST', '/api/social/posts/:channel/:id/comments/:comment/delete', deletePostCommentRoute],
  ['POST', '/api/social/posts/:channel/:id/share', sharePostRoute],
  ['POST', '/api/social/posts/:channel/:id/vote', voteRoute],
  ['POST', '/api/social/posts/:channel/:id/enter', enterContestRoute],
  ['POST', '/api/social/posts/:channel/:id/guess', guessPriceRoute],
  ['POST', '/api/social/posts/:channel/:id/judge', judgeRoute],
  ['POST', '/api/social/posts/:channel/:id/delete', removePostRoute],
  ['POST', '/api/social/posts/:channel/:id/pin', pinPostRoute],
  ['POST', '/api/social/posts/:channel/:id/edit', editPostRoute],
  ['POST', '/api/social/posts/:channel/:id/accept', acceptAnswerRoute],
  ['GET', '/api/messages', inboxRoute],
  ['GET', '/api/messages/:handle', threadRoute],
  ['POST', '/api/messages/:handle/send', sendMessageRoute],
  ['POST', '/api/messages/:handle/react', reactToMessageRoute],
  ['POST', '/api/messages/:handle/block', blockRoute],
  ['POST', '/api/messages/:handle/mute', muteRoute],
  ['GET', '/api/messages/:handle/items', dealItemsRoute],
  ['POST', '/api/message-photos', uploadChatPhotoRoute],
  ['POST', '/api/message-photos/discard', discardChatPhotoRoute],
  ['POST', '/api/messages/:handle/delete', deleteMessageRoute],
  ['GET', '/api/messages/:handle/photos/:name', chatPhotoRoute],
  ['GET', '/api/proofs/:name', proofRoute],
  ['GET', '/api/u/:handle', publicProfileRoute],
  ['POST', '/api/me/username', setUsernameRoute],
  ['GET', '/api/orders/:id/state', orderStateRoute],
  ['GET', '/api/orders/:id/checkout', checkoutRoute],
  ['POST', '/api/orders/:id/pay', payRoute],
  ['POST', '/api/orders/:id/refund-credit', refundCreditRoute],
  ['POST', '/api/orders/:id/credit-ack', ackCreditRefundRoute],
  ['POST', '/api/orders/:id/credit-apply', applyCreditRoute],
  ['POST', '/api/orders/:id/credit-hold', holdCreditRoute],
  ['POST', '/api/orders/:id/refund-new', startRefundRoute],
  ['POST', '/api/orders/:id/offer-credit', offerMoreCreditRoute],
  ['POST', '/api/orders/:id/offer-choose', chooseOfferRefundRoute],
  ['GET', '/api/me/refunds', myRefundsRoute],
  ['GET', '/api/me/pending-reviews', pendingReviewsRoute],
  ['GET', '/api/me/disputes', myDisputesRoute],
  ['POST', '/api/orders/:id/flag-dispute', flagDisputeRoute],
  ['POST', '/api/me/purchases/pay', payMoreRoute],
  ['POST', '/api/orders/:id/claim-payment', claimPaymentRoute],
  ['POST', '/api/orders/:id/hold', holdForPaymentRoute],
  ['POST', '/api/orders/:id/settle-claim', settleClaimRoute],
  ['POST', '/api/orders/:id/reject', rejectOrderRoute],
  ['POST', '/api/orders/:id/close', closeOrderRoute],
  ['POST', '/api/orders/:id/confirm', confirmRoute],
  ['POST', '/api/orders/:id/not-received', notReceivedRoute],
  ['POST', '/api/orders/:id/dispute', openDisputeRoute],
  ['POST', '/api/orders/:id/review', reviewRoute],
  ['PUT', '/api/orders/:id/review', reviewRoute],
  ['POST', '/api/orders/:id/unboxing', unboxingRoute],
  ['POST', '/api/orders/:id/cancel', cancelOrderRoute],
  ['GET', '/api/orders/:id/freed-spots', freedSpotsRoute],
  ['POST', '/api/orders/:id/slip-refund', slipRefundRoute],
  ['POST', '/api/orders/:id/discard', discardCheckoutRoute],
  ['POST', '/api/orders/:id/reversal/request-details', requestReversalDetailsRoute],
  ['POST', '/api/orders/:id/reversal/confirm-details', confirmReversalDetailsRoute],
  ['POST', '/api/orders/:id/reversal/submit', submitReversalRoute],
  ['POST', '/api/orders/:id/reversal/ack', ackReversalRoute],
  ['POST', '/api/orders/:id/reversal/dispute', raiseDisputeRoute],
  ['GET', '/api/me/reversal-details', reversalDetailsRoute],
  ['POST', '/api/me/reversal-details/save', saveReversalDetailsRoute],
  ['GET', '/api/disputes/:id', readDisputeRoute],
  ['POST', '/api/disputes/:id/reply', replyDisputeRoute],
  ['POST', '/api/disputes/:id/offer', offerDisputeRoute],
  ['POST', '/api/disputes/:id/accept', acceptDisputeRoute],
  ['POST', '/api/disputes/:id/withdraw', withdrawDisputeRoute],
  ['POST', '/api/disputes/:id/escalate', escalateDisputeRoute],
  ['POST', '/api/disputes/:id/decide', decideDisputeRoute],
  ['POST', '/api/disputes/:id/agree', agreeDisputeRoute],
  ['POST', '/api/disputes/:id/close-order', closeOrderDisputeRoute],
  ['POST', '/api/disputes/:id/take-down', takeDownDisputeRoute],
  ['POST', '/api/disputes/:id/release', releaseDisputeRoute],
  ['POST', '/api/disputes', raiseSubjectDisputeRoute],
  ['GET', '/api/community/cases', communityCasesRoute],
  ['POST', '/api/community/appeals/:id/decide', decideAppealRoute],
  ['POST', '/api/community/availability', communityAvailabilityRoute],
  ['GET', '/api/community/managers', communityManagersRoute],
  ['GET', '/api/community/notices', communityNoticesRoute],
  ['GET', '/api/community/team', communityTeamRoute],
  ['GET', '/api/community/standing/:id', communityStandingRoute],
  ['GET', '/api/quest/me', questMeRoute],
  ['POST', '/api/quest/checkin', questCheckInRoute],
  ['POST', '/api/quest/claim', questClaimRoute],
  ['POST', '/api/quest/reveal', questRevealRoute],
  ['POST', '/api/quest/repair', questRepairRoute],
  ['GET', '/api/boards', boardsListRoute],
  ['POST', '/api/boards/join', boardJoinRoute],
  ['POST', '/api/boards/leave', boardLeaveRoute],
  ['GET', '/api/boards/board/:id', boardReadRoute],
  ['GET', '/api/users/:id/collector', collectorRoute],
  ['GET', '/api/users/:id/collection', publicCollectionRoute],
  ['GET', '/api/learn', learnRoute],
  ['GET', '/api/ops/learn', opsLearnRoute],
  ['POST', '/api/ops/learn/save', opsLearnSaveRoute],
  ['POST', '/api/ops/learn/reset', opsLearnResetRoute],
  ['GET', '/api/ops/settings', opsSettingsRoute],
  ['POST', '/api/ops/settings/save', opsSettingsSaveRoute],
  ['GET', '/api/route-words', routeWordsRoute],
  ['GET', '/api/ops/route-library', opsRouteLibraryRoute],
  ['POST', '/api/ops/route-samples/save', opsRouteSamplesSaveRoute],
  ['POST', '/api/ops/route-words/save', opsRouteWordsSaveRoute],
  ['POST', '/api/ops/route-common/save', opsRouteCommonSaveRoute],
  ['POST', '/api/ops/route-buttons/save', opsRouteButtonsSaveRoute],
  ['POST', '/api/reports', reportCreateRoute],
  ['GET', '/api/ops/reports', opsReportsRoute],
  ['GET', '/api/ops/photo-learning', opsPhotoLearningRoute],
  ['POST', '/api/ops/photo-cases/:listingId/correct', opsPhotoCorrectRoute],
  ['POST', '/api/ops/photo-cases/:listingId/fine', opsPhotoFineRoute],
  ['POST', '/api/ops/listings/:id/fix', opsListingFixRoute],
  ['POST', '/api/ops/reports/:id/resolve', opsReportResolveRoute],
  ['GET', '/api/me/collection', myCollectionRoute],
  ['POST', '/api/me/collection/add', collectionAddRoute],
  ['POST', '/api/me/collection/edit', collectionEditRoute],
  ['POST', '/api/me/collection/remove', collectionRemoveRoute],
  ['POST', '/api/me/collection/groups', collectionGroupsRoute],
  ['GET', '/api/ops/users', adminUsersRoute],
  ['GET', '/api/ops/users/:id', adminUserDetailRoute],
  ['POST', '/api/ops/users/:id/suspend', adminSuspendRoute],
  ['POST', '/api/ops/users/:id/delete', adminDeleteUserRoute],
  ['POST', '/api/ops/users/:id/manager', adminManagerRoute],
  ['POST', '/api/ops/users/:id/rights', adminRightsRoute],
  ['GET', '/api/ops/email-usage', adminEmailUsageRoute],
  ['POST', '/api/ops/resources/delete', adminDeleteResourceRoute],
  ['POST', '/api/ops/photos/scan', adminPhotoScanRoute],
  ['POST', '/api/ops/photos/cleanup', adminPhotoCleanupRoute],
  ['GET', '/api/ops/disputes', adminDisputesRoute],
  ['POST', '/api/ops/disputes/:id/reassign', adminReassignRoute],
  ['GET', '/api/ops/actions', adminActionsRoute],
  ['POST', '/api/ops/actions/:id/decide', adminDecideActionRoute],
  ['GET', '/api/ops/ledger', adminLedgerRoute],
  ['GET', '/api/ops/reviews', adminReviewsRoute],
  ['GET', '/api/ops/business-requests', adminBusinessRequestsRoute],
  ['POST', '/api/ops/users/:id/business', adminBusinessRoute],
  ['GET', '/api/ops/behaviour-reviews', adminBehaviourReviewsRoute],
  ['POST', '/api/ops/users/:id/behaviour-review', adminBehaviourReviewRoute],
  ['GET', '/api/pricing', pricingRoute],
  ['GET', '/api/me/fees', myFeesRoute],
  ['GET', '/api/places/pin/:pin', pinPlaceRoute],
  ['GET', '/api/me/addresses', addressesRoute],
  ['POST', '/api/me/addresses', addressesRoute],
  ['PUT', '/api/me/addresses/:addressId', oneAddressRoute],
  ['DELETE', '/api/me/addresses/:addressId', oneAddressRoute],
  ['POST', '/api/me/addresses/:addressId/default', defaultAddressRoute],
  ['POST', '/api/orders/:id/ship-to', orderShipToRoute],
  ['POST', '/api/orders/:id/address-check', addressCheckRoute],
  ['POST', '/api/orders/:id/ship-to/request', shipToRequestRoute],
  ['POST', '/api/orders/:id/ship-to/decide', shipToDecideRoute],
  ['GET', '/api/me/insights/places', shopPlacesRoute],
  ['GET', '/api/ops/places', opsPlacesRoute],
  ['POST', '/api/me/fees/pay', payFeesRoute],
  ['GET', '/api/me/pro', myProRoute],
  ['GET', '/api/pro/status', proStatusRoute],
  ['POST', '/api/me/pro/buy', buyProRoute],
  ['POST', '/api/me/pro/redeem/check', checkVoucherRoute],
  ['POST', '/api/me/pro/redeem', redeemVoucherRoute],
  ['POST', '/api/me/pro/trial', startTrialRoute],
  ['GET', '/api/me/gifts', listGivenRoute],
  ['POST', '/api/me/gifts/give', giveRoute],
  ['GET', '/api/me/gifts/received', receivedGiftsRoute],
  ['POST', '/api/me/gifts/:id/answer', answerGiftRoute],
  ['GET', '/api/me/store-credit', myStoreCreditRoute],
  ['GET', '/api/ops/pricing', opsPricingRoute],
  ['POST', '/api/ops/pricing/save', opsSavePricingRoute],
  ['GET', '/api/ops/pro/vouchers', opsVouchersRoute],
  ['POST', '/api/ops/pro/vouchers/make', opsMakeVouchersRoute],
  ['POST', '/api/ops/pro/vouchers/:code/toggle', opsToggleVoucherRoute],
  ['POST', '/api/ops/pro/vouchers/:code/edit', opsEditVoucherRoute],
  ['POST', '/api/ops/pro/grant', opsGrantProRoute],
  ['GET', '/api/ops/fees', opsFeesRoute],
  ['POST', '/api/ops/fees/:id/refresh', opsRefreshFeesRoute],
  ['POST', '/api/ops/fees/:id/waive', opsWaiveFeesRoute],
  ['POST', '/api/me/cancels/appeal', cancelAppealRoute],
  ['POST', '/api/me/behaviour/appeal', behaviourAppealRoute],
  ['GET', '/api/me/behaviour/appeal', behaviourAppealRoute],
  ['GET', '/api/ops/cancels', opsCancelsRoute],
  ['POST', '/api/ops/cancels/:id/decide', opsCancelDecideRoute],
  ['GET', '/api/loyalty/shop/:id', shopLoyaltyRoute],
  ['GET', '/api/me/loyalty', myLoyaltyRoute],
  ['GET', '/api/me/loyalty/cards', myCardsRoute],
  ['POST', '/api/me/loyalty/cards/save', saveCardRoute],
  ['POST', '/api/me/loyalty/cards/:id/delete', deleteCardRoute],
  ['GET', '/api/me/loyalty/rewards', shopRewardsRoute],
  ['POST', '/api/me/loyalty/rewards/:id/use', useRewardRoute],
  ['POST', '/api/orders/:id/loyalty-pick', pickAtCheckoutRoute],
  ['GET', '/api/ops/audit', adminAuditRoute],
  ['GET', '/api/dna/view/:id', dnaViewRoute],
  ['POST', '/api/dna/view/:id/reviews', dnaReviewRoute],
  ['POST', '/api/dna/view/:id/merge', dnaMergeRoute],
  ['POST', '/api/dna/view/:id/delete', dnaDeleteRoute],
  ['GET', '/api/dna/view/:id/manage', dnaManageRoute],
  ['POST', '/api/dna/view/:id/split', dnaSplitRoute],
  ['POST', '/api/dna/view/:id/rename', dnaRenameRoute],
  ['GET', '/api/dna/view/:id/ask', dnaAskRoute],
  ['GET', '/api/dna/check/:id', dnaCheckRoute],
  ['POST', '/api/dna/check/:id/focus', dnaFocusRoute],
  ['POST', '/api/dna/check/:id/confirm', dnaConfirmRoute],
  ['POST', '/api/dna/vote', dnaVoteRoute],
  ['GET', '/api/ops/dna-reports', dnaReportsRoute],
  ['POST', '/api/ops/dna-reports/:id/resolve', dnaReportResolveRoute],
  ['GET', '/api/ops/photo-dna', photoDnaListRoute],
  ['POST', '/api/dna/photo/add', photoDnaAddRoute],
  ['POST', '/api/ops/photo-dna/decide', photoDnaDecideRoute],
  ['POST', '/api/dna/view/:id/follow', dnaFollowRoute],
  ['POST', '/api/dna/view/:id/want', dnaWantRoute],
  ['GET', '/api/dna/of/listing/:id', dnaOfListingRoute],
  ['GET', '/api/dna/of/post/:channel/:id', dnaOfPostRoute],
  ['GET', '/api/dna/of/want/:buyer/:id', dnaOfWantRoute],
  ['GET', '/api/dna/trending', dnaTrendingRoute],
  ['GET', '/api/dna/search', dnaSearchRoute],
  ['POST', '/api/dna/fix', dnaFixRoute],
  ['GET', '/api/wants', wantsBoardRoute],
  ['POST', '/api/wants/new', wantPostRoute],
  ['GET', '/api/wants/:id', wantReadRoute],
  ['POST', '/api/wants/:id/offers', wantOfferRoute],
  ['POST', '/api/wants/:id/close', wantCloseRoute],
  ['POST', '/api/wants/:id/me', wantAlsoMeRoute],
  ['GET', '/api/me/insights', insightsRoute],
  ['GET', '/api/me/coach', coachRoute],
  ['POST', '/api/me/coach/events', coachEventsRoute],
  ['POST', '/api/me/coach/answer', coachAnswerRoute],
  ['POST', '/api/me/coach/chat', coachChatRoute],
  ['POST', '/api/me/coach/prefs', coachPrefsRoute],
  ['GET', '/api/me/coach/bench', coachBenchRoute],
  ['POST', '/api/ai/scan', aiScanRoute],
  ['GET', '/api/ops/coach', opsCoachRoute],
  ['GET', '/api/me/interest', interestRoute],
  ['GET', '/api/me/market', marketRoute],
  ['GET', '/api/shops/search', searchShopsRoute],
  ['GET', '/api/shops/for-you', shopsForYouRoute],
  ['GET', '/api/shops/:id/tags', shopTagsRoute],
  ['GET', '/api/shop-tags/:slug', shopsByTagRoute],
  ['GET', '/api/me/tag-insights', tagInsightsRoute],
  ['GET', '/api/me/profit-templates', listProfitTemplatesRoute],
  ['POST', '/api/me/profit-templates/save', saveProfitTemplateRoute],
  ['POST', '/api/me/profit-templates/:id/delete', deleteProfitTemplateRoute],
  ['GET', '/api/me/calcs', listSavedCalcsRoute],
  ['POST', '/api/me/calcs/save', saveSavedCalcRoute],
  ['POST', '/api/me/calcs/:id/delete', deleteSavedCalcRoute],
  ['GET', '/api/me/costs', costsRoute],
  ['POST', '/api/me/listings/:id/cost-sheet', saveCostSheetRoute],
  ['POST', '/api/me/order-costs', saveOrderCostsBatchRoute],
  ['GET', '/api/me/deep', deepRoute],
  ['GET', '/api/me/sales-report', salesReportRoute],
  ['POST', '/api/me/nudge', nudgeRoute],
  ['GET', '/api/me/customers', customersRoute],
  ['POST', '/api/me/customers/message', messageGroupRoute],
  ['GET', '/api/me/customers/:buyerId', customerRoute],
  ['POST', '/api/me/customers/:buyerId/address-ask', addressAskRoute],
  ['GET', '/api/me/data/overview', dataOverviewRoute],
  ['GET', '/api/routes', listRoutesRoute],
  ['GET', '/api/step-days', stepDaysRoute],
  ['POST', '/api/routes/new', saveRouteRoute],
  ['POST', '/api/routes/:id/delete', deleteRouteRoute],
  ['POST', '/api/routes/:id/apply', applyRouteRoute],
  ['POST', '/api/lots/:id/close', closeLotRoute],
  ['GET', '/api/lots/:id/candidates', lotCandidatesRoute],
  ['POST', '/api/lots/:id/items', addItemsRoute],
  ['POST', '/api/lots/:id/step', stepLotRoute],
  ['POST', '/api/lots/:id/note', noteOnLotRoute],
  ['POST', '/api/lots/:id/route', setLotRouteRoute],
  ['POST', '/api/orders/:id/step', stepItemRoute],
  ['GET', '/api/me/items', myItemsRoute],
  ['POST', '/api/me/orders/answer', answerOrdersRoute],
  ['POST', '/api/me/listings/batch', batchListingsRoute],
  ['GET', '/api/me/drafts', listDraftsRoute],
  ['POST', '/api/me/drafts/save', saveDraftRoute],
  ['POST', '/api/me/drafts/:id/delete', deleteDraftRoute],
  ['GET', '/api/templates', listTemplatesRoute],
  ['POST', '/api/templates/new', saveTemplateRoute],
  ['POST', '/api/templates/:id/delete', deleteTemplateRoute],
  ['POST', '/api/uploads', uploadRoute],
  ['POST', '/api/uploads/discard', discardUploadRoute],
  ['GET', '/api/photos/:name', photoRoute],
  ['POST', '/api/orders/:id/lot', assignOrderToLotRoute],
  ['GET', '/api/services', servicesHubRoute],
  ['GET', '/api/me/services', myServicesRoute],
  ['GET', '/api/me/service-stores', myServiceStoresRoute],
  ['GET', '/api/service-stores/:kind/:ownerId/insights', storeInsightsRoute],
  ['GET', '/api/service-search/:kind', serviceSearchRoute],
  ['POST', '/api/me/services/apply', applyStoreRoute],
  ['GET', '/api/me/crew/:sellerId/:lotId', crewLotRoute],
  ['POST', '/api/service-stores/forwarder/:ownerId/respond', respondLotRoute],
  ['POST', '/api/service-stores/artist/:ownerId/jobs/:orderId', artistActRoute],
  ['POST', '/api/service-stores/artist/:ownerId/pieces/:pieceId/mine', confirmPieceRoute],
  ['GET', '/api/service-stores/:kind/:ownerId', storeConsoleRoute],
  ['POST', '/api/service-stores/:kind/:ownerId/save', saveStoreRoute],
  ['POST', '/api/service-stores/:kind/:ownerId/team', storeTeamRoute],
  ['GET', '/api/service-stores/:kind/:ownerId/work', storeWorkRoute],
  ['GET', '/api/service-stores/:kind/:ownerId/quests', serviceQuestsRoute],
  ['POST', '/api/service-stores/:kind/:ownerId/quests/claim', serviceClaimRoute],
  ['GET', '/api/service-stores/:kind/:ownerId/coach', serviceCoachRoute],
  ['POST', '/api/service-stores/:kind/:ownerId/coach/tip', serviceTipRoute],
  ['GET', '/api/me/businesses', businessesRoute],
  ['POST', '/api/me/coach/crew', crewCoachRoute],
  ['POST', '/api/ops/demo-stores', opsDemoStoresRoute],
  ['GET', '/api/service-store/:kind/:slug', storePageRoute],
  ['POST', '/api/service-store/:kind/:ownerId/requests', submitRequestRoute],
  ['GET', '/api/service-store/:kind/:ownerId/channel', channelRoute],
  ['POST', '/api/service-store/:kind/:ownerId/channel', channelPostRoute],
  ['POST', '/api/service-store/:kind/:ownerId/channel/:id/delete', channelDeleteRoute],
  ['POST', '/api/service-store/:kind/:ownerId/follow', followStoreRoute],
  ['POST', '/api/service-store/:kind/:ownerId/reviews', rateStoreRoute],
  ['GET', '/api/me/service-requests', myRequestsRoute],
  ['GET', '/api/me/assigned-requests', assignedRequestsRoute],
  ['GET', '/api/service-requests/:kind/:ownerId/:id', requestRoute],
  ['POST', '/api/service-requests/:kind/:ownerId/:id/act', requestActRoute],
  ['GET', '/api/service-stores/:kind/:ownerId/requests', storeRequestsRoute],
  ['POST', '/api/service-store/:kind/:ownerId/quotes', askQuoteRoute],
  ['GET', '/api/me/service-quotes', myQuotesRoute],
  ['GET', '/api/service-stores/:kind/:ownerId/quotes', storeQuotesRoute],
  ['GET', '/api/service-quotes/:kind/:ownerId/:id', quoteRoute],
  ['POST', '/api/service-quotes/:kind/:ownerId/:id/act', quoteActRoute],
  ['POST', '/api/service-store/:kind/:ownerId/quotes/send', sendQuoteRoute],
  ['POST', '/api/service-stores/:kind/:ownerId/links', paymentLinkRoute],
  ['POST', '/api/service-store/artist/:ownerId/pieces/:pieceId/buy', buyPieceRoute],
  ['GET', '/api/service-stores/:kind/:ownerId/parcel-lots', parcelLotsRoute],
  ['POST', '/api/service-stores/:kind/:ownerId/parcel-lots', parcelLotsChangeRoute],
  ['POST', '/api/service-stores/:kind/:ownerId/parcel-lots/:lotId', parcelLotsChangeRoute],
  ['GET', '/api/lots/:id/forwarders', lotForwarderOptionsRoute],
  ['POST', '/api/lots/:id/forwarder-store', bookForwarderRoute],
  ['GET', '/api/orders/:id/services', orderServicesRoute],
  ['POST', '/api/orders/:id/insurance', setInsuranceRoute],
  ['POST', '/api/orders/:id/commission', commissionRoute],
  ['POST', '/api/orders/:id/commission/act', commissionActRoute],
  ['GET', '/api/ops/stores', opsStoresRoute],
  ['POST', '/api/ops/stores/:kind/:ownerId/review', opsReviewRoute],
  ['GET', '/api/me/service/consignments', consignmentsRoute],
  ['GET', '/api/me/service/distribution', distributionRoute],
  ['GET', '/api/me/service/distribution/:id', distributionDetailRoute],
  ['POST', '/api/lots/:id/crew', setCrewRoute],
  ['GET', '/api/services/:kind', serviceDirectoryRoute],
  ['GET', '/api/power-sales', powerSalesRoute],
  ['POST', '/api/power-sales/new', powerSaleCreateRoute],
  ['GET', '/api/power-sales/:id', powerSaleReadRoute],
  ['POST', '/api/power-sales/:id/stop', powerSaleStopRoute],
  ['GET', '/api/showcase/lots', fillingLotsRoute],
  ['GET', '/api/showcase/drops', dropsRoute],
  ['GET', '/api/showcase/drops/:sellerId/:id', dropRoute],
  ['POST', '/api/showcase/drops/:sellerId/:id/remind', remindRoute],
  ['POST', '/api/listings/:id/waitlist', preOrderWaitlistRoute],
  ['GET', '/api/me/waitlist', myWaitlistRoute],
  ['GET', '/api/me/waitlist-requests', waitlistRequestsRoute],
  ['POST', '/api/listings/:id/preorder/edit', preOrderEditRoute],
  ['POST', '/api/listings/:id/preorder/decide', preOrderDecideRoute],
  ['GET', '/api/notifications', notificationsRoute],
  ['POST', '/api/notifications/read', notificationsReadRoute],
  ['GET', '/api/notifications/settings', notificationSettingsRoute],
  ['POST', '/api/notifications/settings/save', notificationSettingsSaveRoute],
  ['GET', '/api/push/key', pushKeyRoute],
  ['POST', '/api/push/subscribe', pushSubscribeRoute],
  ['POST', '/api/push/unsubscribe', pushUnsubscribeRoute],
  ['POST', '/api/push/test', pushTestRoute],
  ['POST', '/api/me/device', deviceReportRoute],
  ['GET', '/api/ops/devices', deviceFiguresRoute],
  ['GET', '/api/ops/overview', opsOverviewRoute],
  ['GET', '/api/ops/action-centre', opsActionCentreRoute],
  ['GET', '/api/ops/inbox', opsInboxRoute],
  ['POST', '/api/ops/inbox/read', opsInboxReadRoute],
  ['POST', '/api/ops/inbox/done', opsInboxDoneRoute],
  ['GET', '/api/ops/warnings', opsWarningsRoute],
  ['GET', '/api/ops/users/:id/history', opsUserHistoryRoute],
  ['GET', '/api/ops/users/:id/chats', opsUserChatsRoute],
  ['GET', '/api/ops/users/:id/chats/:thread', opsUserChatRoute],
  ['GET', '/api/users/:id/reviews', tradeReviewsRoute],
  ['GET', '/api/users/:id/credit', creditRoute],
  ['GET', '/api/users/:id/page-reviews', pageReviewsRoute],
  ['POST', '/api/me/profile', saveProfileRoute],
  ['POST', '/api/users/:id/page-reviews/new', writePageReviewRoute],
];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.map': 'application/json; charset=utf-8',
  // The vendored typefaces. Without this they were served as
  // application/octet-stream, which some engines refuse to parse as a font.
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

function matchRoute(method, pathname) {
  for (const [routeMethod, pattern, handler] of routes) {
    if (routeMethod !== method) continue;
    const patternParts = pattern.split('/');
    const pathParts = pathname.split('/');
    if (patternParts.length !== pathParts.length) continue;

    const params = {};
    let matched = true;
    for (let i = 0; i < patternParts.length; i += 1) {
      const expected = patternParts[i];
      const actual = pathParts[i];
      if (expected.startsWith(':')) params[expected.slice(1)] = decodeURIComponent(actual);
      else if (expected !== actual) {
        matched = false;
        break;
      }
    }
    if (matched) return { handler, params };
  }
  return null;
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
}

/**
 * Pass the handler's own Set-Cookie headers through.
 *
 * This server used to build the cookie itself from the structured `cookies`
 * form, which meant it emitted a session cookie whether or not the API produced
 * a usable header - so a deployment where the cookie never reached the browser
 * looked perfect locally. It now forwards what the handler actually set, and
 * nothing else.
 *
 * `Secure` is the one edit: this server is plain HTTP, and a Secure cookie
 * would be discarded by the browser. Production is HTTPS-only.
 */
function setCookiesOf(result) {
  const headers = result.headers;
  // Like the Functions runtime, which copies headers into a plain object: of
  // several Set-Cookie headers only the last survives. Forwarding them all
  // let a sign-in that lost its session cookie on Azure pass every test here.
  const raw = (headers instanceof Headers ? headers.getSetCookie() : []).slice(-1);
  return raw.map((cookie) =>
    cookie
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part.toLowerCase() !== 'secure')
      .join('; '),
  );
}

// The browser tests bring a certificate: Safari's engine keeps no session cookie
// over plain http, as the cookie is marked Secure (e2e/playwright.config.ts).
const tls = process.env.DEV_TLS_DIR;
const createServer = (answer) => (tls
  ? createHttpsServer({ key: readFileSync(join(tls, 'key.pem')), cert: readFileSync(join(tls, 'cert.pem')) }, answer)
  : createHttpServer(answer));
const server = createServer((request, response) => {
  void (async () => {
    const url = new URL(request.url ?? '/', 'http://localhost');

    const route = matchRoute(request.method ?? 'GET', url.pathname);
    if (route) {
      const raw = await readBody(request);
      const result = await route.handler(
        {
          method: request.method,
          headers: new Headers(Object.entries(request.headers).map(([k, v]) => [k, String(v)])),
          query: url.searchParams,
          params: route.params,
          json: async () => JSON.parse(raw.toString('utf8')),
          text: async () => raw.toString('utf8'),
          // A photo is sent as its own bytes (see readPhotoRequest).
          arrayBuffer: async () => raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength),
        },
        { error: console.error, log: () => {}, warn: console.warn, info: () => {} },
      );

      // Not every route answers with JSON: a photo comes back as bytes with
      // its own content type, the way the Functions host would send it.
      const binary = result.body instanceof Buffer || result.body instanceof Uint8Array;
      // A compressed JSON answer is bytes too, with its headers in a Headers
      // object (http.ts), which spreading would empty.
      const headers = binary
        ? (result.headers instanceof Headers ? Object.fromEntries(result.headers) : { ...(result.headers ?? {}) })
        : { 'Content-Type': 'application/json' };
      const cookies = setCookiesOf(result);
      if (cookies.length > 0) headers['Set-Cookie'] = cookies;
      response.writeHead(result.status ?? 200, headers);
      if (binary) response.end(Buffer.from(result.body));
      else if (result.jsonBody === undefined && typeof result.body === 'string') response.end(result.body);
      else response.end(JSON.stringify(result.jsonBody ?? null));
      return;
    }

    // Shared links answer with the app plus their preview tags, the way the
    // rewrites in staticwebapp.config.json send them to /api/og - and with
    // the original address in the header Static Web Apps uses for it.
    if (/^\/(r|i|s|listing)\//.test(url.pathname)) {
      const headers = new Headers(Object.entries(request.headers).map(([k, v]) => [k, String(v)]));
      headers.set('x-ms-original-url', `http://${request.headers.host ?? 'localhost'}${url.pathname}${url.search}`);
      const result = await ogRoute(
        { headers, query: new URLSearchParams(), params: {}, json: async () => ({}), text: async () => '' },
        { error: console.error, log: () => {}, warn: console.warn, info: () => {} },
      );
      response.writeHead(result.status ?? 200, result.headers ?? {});
      response.end(result.body);
      return;
    }

    // As the rewrite in staticwebapp.config.json does.
    if (url.pathname === '/sitemap.xml') {
      const result = await sitemapRoute(
        { headers: new Headers({ host: request.headers.host ?? 'localhost' }), query: new URLSearchParams(), params: {}, json: async () => ({}), text: async () => '' },
        { error: console.error, log: () => {}, warn: console.warn, info: () => {} },
      );
      response.writeHead(result.status ?? 200, result.headers ?? {});
      response.end(result.body);
      return;
    }

    if (url.pathname.startsWith('/api/')) {
      response.writeHead(404, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ error: 'not_found', message: 'No such API route.' }));
      return;
    }

    // Static files, with SPA fallback. Two bundles, so the fallback depends on
    // which one the path belongs to - mirroring the rewrite in
    // staticwebapp.config.json rather than reimplementing a different rule.
    const relative = normalize(url.pathname).replace(/^(\.\.[/\\])+/, '');
    // `/` and `/discover` have pages of their own, with their first screens already in them.
    let filePath = join(staticRoot, url.pathname === '/' ? 'index.html' : url.pathname === '/discover' ? 'first-discover.html' : relative);
    const found = await stat(filePath).catch(() => null);
    if (!found?.isFile()) {
      const isOps = url.pathname === '/admin' || url.pathname.startsWith('/admin/');
      filePath = join(staticRoot, isOps ? 'admin.html' : 'app.html');
    }

    response.writeHead(200, {
      'Content-Type': MIME[extname(filePath)] ?? 'application/octet-stream',
    });
    createReadStream(filePath).pipe(response);
  })().catch((err) => {
    console.error(err);
    if (!response.headersSent) response.writeHead(500);
    response.end('Internal error');
  });
});

const port = Number(process.env.PORT ?? 5173);
server.listen(port, () => console.log(`Figmark dev server on ${tls ? 'https' : 'http'}://127.0.0.1:${port}`));

/* The clock Function App runs the power-sale, push, pre-order and games clocks as
   timer triggers (api/src/clocks.ts); this server has no host, so it keeps the
   same once-a-minute beat itself. */
const { tickPowerSales } = await import(new URL('power-sale.js', apiRoot));
const { closeDuePreOrders } = await import(new URL('preorder.js', apiRoot));
const { settleDueGames } = await import(new URL('../play.js', apiRoot));
const { sendHeldPushes } = await import(new URL('../push.js', apiRoot));
const { getRepository } = await import(new URL('../data/index.js', apiRoot));
setInterval(() => {
  void getRepository().then((repository) => tickPowerSales(repository)).catch(() => undefined);
  void getRepository().then((repository) => sendHeldPushes(repository)).catch(() => undefined);
  void getRepository().then((repository) => closeDuePreOrders(repository)).catch(() => undefined);
  void getRepository().then((repository) => settleDueGames(repository)).catch(() => undefined);
}, 60_000).unref();
