import { onDealChanged } from '../live';
import { HAS_KEYBOARD } from '../keyboard';
import { CreditChip } from '../components/Billing';
import { ReviewWords, reviewWordsOk } from '../components/ReviewWords';
import { REVIEWED_EVENT } from '../components/PendingReviewsPrompt';
import { DenyChoice, defaultDenyOutcome, lastDenyChance, type DenyOutcome } from '../components/DenyChoice';
import { SkelBlock } from '../components/PageSkeletons';
import { daysAgainstPromise, dueBy, etaLabel, punctuality } from '@shared/delivery-eta';
import { InfoTip } from '../components/InfoTip';
import { liveAddOns, orderTotalMinor, shippingNotYetDueMinor } from '@shared/service-stores';
import { DirectDealNote, RaiseDisputeModal } from '../components/DisputeFlows';
import { RestockChoice } from '../components/RestockChoice';
import { FreedSpotChoice, spotFor } from '../components/FreedSpotChoice';
import { ManagerMark } from '../components/ManagerBadge';
import { compressImage } from '../imageCompress';
import { OrderServices } from '../components/OrderServices';
import { OfferRefundChoice } from '../components/OfferRefundChoice';
import { Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { FileIntoLot } from '../components/FileIntoLot';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { BackBar, canGoBack } from '../components/ScrollManager';
import { OrderCode } from '../components/OrderItems';
import { isDirect, isLotEvent } from '@shared/fulfilment';
import {
  WAITING_FOR_A_LOT, laneFlags, lotNo, lotOffset, lotTag, WAITING_FOR_LOT, itemLeaveIndex, renderStepText, stepNameKey, stepTickKey,
} from '@shared/routes';
import { NOT_RECEIVED_EXTRA_DAYS, NOT_RECEIVED_MAX, awaitingBuyerConfirm, buyerSettled, daysLeft, daysSince, isOpenUnpaid, isStopped, nothingAtStake, disputeOpensAt, shippingOwedMinor, type DisputeSubject, type OrderSide } from '@shared/orders';
import { confirmAsk } from '../components/Ask';
import { DueIcon } from '../components/ShipDialog';
import { DISPUTE_TOPIC_LABELS, reasonsFor } from '@shared/disputes';
import { DISPUTE_REASON_LABELS, type OrderCheckpoint } from '@shared/enums';
import type { BuyerReversalDetails, Order, SellerPaymentDetails } from '@shared/models';
import {
  ApiRequestError, api,
  type Checkout, type EvidenceDraft, type OrderPreOrder, type OrderState, type OrderTracking,
  type FreedSpots,
  type SpotChoice,
} from '../api';
import { LotPhaseBadge } from '../components/LotName';
import { Ladder } from '../components/Ladder';
import { ReportButton } from '../components/ReportButton';
import { ProofPicker } from '../components/ProofPicker';
import { Lightbox } from '../components/Lightbox';
import { PaymentHistory } from '../components/MoneyParts';
import { creditLeft, onlyCreditPaid, orderMoney } from '@shared/payments';
import { HOLD_MINUTES } from '@shared/stock-holds';
import { ErrorNotice, Icon, LevelChip, Modal, PersonLink, PageError, useConfirm } from '../components/ui';
import { ShipmentChip, StatusBanner, buyerStatus, factsFromOrder, sellerStatus } from '../components/OrderStatus';
import { ShareTracking } from '../components/ShareTracking';
import { paymentNote } from '../components/PaymentProof';
import { DirectTrack, TrackHero, endedOf, stepEmoji, withLastMile } from '../components/OrderTrack';
import { DaysChip, useShopDays } from '../components/StepDays';
import { daysLeftRange } from '@shared/step-days';
import { useStepActs } from '../components/StepActs';
import { useLotStepUndo } from '../components/LotStepUndo';
import { ItemCard, PriceChangeNote, Urgency } from '../components/ListingBlocks';
import { Svg } from '../components/BlockIcons';
import type { Listing } from '@shared/models';
import { formatDate, formatDateOrdinal, formatDateTime, formatMoney, timeAgo } from '../format';
import { AffiliateOwed, ReferredBy } from '../components/Affiliate';
import { shopBadge, type ShareSpec } from '../components/ShareKit';
import { OrderPhotos } from '../components/OrderPhotos';
import { PageLoading, useToast } from '../components/Feedback';
import { SuccessMoment, firstTime } from '../components/SuccessMoment';
import { SlideToConfirm } from '../components/SlideToConfirm';
import { haptic } from '../haptics';
import { PayCard } from '../components/PayClock';
import '../styles/OrderPage.css';
import { Select } from '../components/Select';
import { PriceBreakdown } from '../components/Offers';
import { CheckoutDeals } from '../components/OffersBlock';
import { ReviewPhotoPicker, ReviewPhotoStrip, keepReviewPhotos } from '../components/ReviewPhotos';
import { ReviewItemLink } from '../components/DnaKit';
import { REVIEW_PHOTO_MAX } from '@shared/models';
import { AddressText, ShipToPicker } from '../components/Shipping';
import { TOGETHER_OFFER_KINDS, addressAskOpensAt, addressLines, defaultAddress } from '@shared/shipping';
import { CustomerPopup } from '../components/CustomerPopup';
import { movieKindFor, stepTitle, useStepMovieOnce } from '../components/StepMovieHost';
import { onDemand } from '../onDemand';

/** The picture of the moment, drawn once the order itself is on screen. */
const MomentPicture = onDemand(() => import('../components/ShareSheet').then((module) => module.MomentBanner), 'quiet');
const MomentBanner = (props: { spec: ShareSpec; title: string; note: string }) => <Suspense fallback={null}><MomentPicture {...props} /></Suspense>;

/**
 * One order, as the buyer sees it.
 *
 * Nothing here mentions a shipment lot. The timeline is the order's own
 * history, so an item moved into a later consignment gains an event rather
 * than rewinding, and the only facts inherited from the lot are the tracking
 * reference and the dispatch estimate.
 */
/**
 * Colour for the order's own status chip.
 *
 * Kept distinct on purpose - `rejected` and `cancelled` read the same colour
 * only by accident, and section 21 is explicit that the two must never be
 * confused. Colour is never the only signal: the word beside it is the same
 * `order.status` text either way.
 */
function statusTone(status: Order['status']): string {
  switch (status) {
    case 'delivered': case 'cancelled_reversed': return 'ok';
    case 'rejected': case 'dispute_raised': return 'danger';
    case 'cancelled': return 'quiet';
    case 'payment_reversal_pending': return 'accent';
    default: return 'warn';
  }
}

export function OrderPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const arrived = useLocation().state as { from?: string; act?: OrderCheckpoint } | null;
  const cameFrom = arrived?.from ?? null;
  const [data, setData] = useState<OrderTracking | null>(null);
  const [state, setState] = useState<OrderState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  /** Presses of the header's Cancel order and Dispute, each opening its panel below. */
  const [cancelAsk, setCancelAsk] = useState(0);
  const [disputeAsk, setDisputeAsk] = useState(0);
  /** "I received it" just went through: the moment, then the review. */
  const [confirmed, setConfirmed] = useState(false);
  const [tab, setTab] = useState<'tracking' | 'details'>('tracking');
  /** The shop's look at this buyer: history, ratings, address, profile. */
  const [customerOpen, setCustomerOpen] = useState(false);

  // Two calls because they answer different questions - where the parcel is,
  // and what may be done about it - and the second settles the held-payment clock on
  // the way past, so it has to be re-read after every action.
  const load = useCallback(async () => {
    try {
      const [tracking, current] = await Promise.all([api.orderTracking(id), api.orderState(id)]);
      setData(tracking);
      setState(current);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load this order.');
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);
  // Rated from the pending-reviews popup: show it here too.
  useEffect(() => {
    const onRated = () => { void load(); };
    window.addEventListener(REVIEWED_EVENT, onRated);
    return () => window.removeEventListener(REVIEWED_EVENT, onRated);
  }, [load]);

  /* Opened from the "Did it arrive?" prompt: straight to the place it asked
     about - the review, the arrival card, or the dispute. Once per visit. */
  const [search] = useSearchParams();
  const jumped = useRef(false);
  useEffect(() => {
    if (!state || jumped.current) return;
    const to = search.get('review') ? 'order-review' : search.get('arrived') ? 'order-arrival' : null;
    if (search.get('dispute')) { jumped.current = true; setDisputeAsk((n) => n + 1); return; }
    if (!to) return;
    jumped.current = true;
    requestAnimationFrame(() => document.getElementById(to)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  }, [state, search]);

  /* A step inside its three minutes is on no timeline yet, the buyer's or
     the shop's. Read again once it lands, so whoever has this page open sees
     it - or sees it gone - without reloading. A phone that slept through the
     moment reads again when it wakes. */
  const settlesAt = data?.settlesAt ?? null;
  useEffect(() => {
    if (!settlesAt) return undefined;
    const due = Date.parse(settlesAt) + 1500;
    const timer = window.setTimeout(() => void load(), Math.max(0, due - Date.now()));
    const onFront = () => {
      if (document.visibilityState === 'visible' && Date.now() >= due) void load();
    };
    document.addEventListener('visibilitychange', onFront);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onFront);
    };
  }, [settlesAt, load]);

  /* The seller's buttons, on the timeline rungs they reach - the last mile
     included, so there is one place to work an item, not a card and a ladder. */
  // Opened from an order card's Dispatched or Delivered button: that press asks first, here.
  /* The lot's countries fill {origin} and {destination} in the steps and on the buttons. */
  const places = data?.route ? { origin: data.route.originCountry, destination: data.route.destinationCountry } : undefined;
  /* A step photo changes the timeline as well as the photos: read both again. */
  const acts = useStepActs(state, load, arrived?.act ?? null, places, () => setChanging(true),
    data ? { list: data.order.photos ?? [], onChange: () => void load() } : undefined);
  /* The lot's latest step, taken back from here: it moves the whole lot. */
  const lotUndo = useLotStepUndo(data?.route?.lotId ?? null, data?.order.stageHistory ?? [], load);
  /* The buyer, arriving after a step - from its notification, most often -
     sees that step's movie once: the items going into the box, the van
     driving off. The shop sees it when it presses. */
  const latestMove = (() => {
    if (!data || !state || state.side !== 'buyer' || data.order.placedAt === null) return null;
    /* The newest step by its date: the history is not always in date order. */
    const event = data.order.stageHistory
      .filter((entry) => (entry.tick || entry.step) && !/undone/i.test(entry.note ?? ''))
      .reduce<(typeof data.order.stageHistory)[number] | null>((latest, entry) =>
        (!latest || entry.enteredAt >= latest.enteredAt ? entry : latest), null);
    if (!event) return null;
    const key = event.tick ?? '';
    const box = data.box && data.box.orders.length > 1 ? data.box.orders : null;
    const said = event.step ? renderStepText(event.step, places ?? {}) : null;
    const title = stepTitle(key, said);
    const kind = movieKindFor(key, said ?? '');
    const awb = data.order.shipment?.awb;
    return {
      key: key || title,
      at: event.enteredAt,
      movie: {
        kind,
        title: box && kind === 'packed' ? 'Packed in one box' : title,
        sub: kind === 'dispatched' && awb ? `AWB ${awb}` : box ? `${box.length} of your orders in one box` : data.order.itemName,
        items: box ? box.map((entry) => ({ name: entry.itemName })) : [{ name: data.order.itemName, photoUrl: data.listing?.photoUrl ?? null }],
      },
    };
  })();
  useStepMovieOnce(data?.order.id ?? null, latestMove);
  /* How long each step usually takes, measured by the system - the same
     ranges for the buyer and the seller. */
  const shopDays = useShopDays(data?.order.sellerId ?? state?.order.sellerId ?? null);

  // The listing itself, only while this is still a checkout: its clock and
  // its stock are what say "decide now", and they are the listing's facts.
  const [full, setFull] = useState<Listing | null>(null);
  /** The shop edited the private deal under this checkout: its clock above is read again. */
  const [dealMoved, setDealMoved] = useState(false);
  const checkoutOf = data && data.order.placedAt === null ? data.listing?.id ?? null : null;
  useEffect(() => {
    if (!checkoutOf) return;
    let cancelled = false;
    void api.listing(checkoutOf).then((result) => !cancelled && setFull(result.listing)).catch(() => undefined);
    return () => { cancelled = true; };
  }, [checkoutOf, dealMoved]);

  if (error && !data) return <PageError message={error} />;
  if (!data || !state) return <PageLoading />;

  const { order } = data;
  /** The lot it is in now, as opposed to the ones it has been in. */
  const latestLotAt = [...order.stageHistory].reverse().find(isLotEvent)?.enteredAt ?? null;
  /* The same headline the list showed for this item, so opening it never
     reads differently from the card that was tapped. */
  const pre = data.listing?.preOrder ?? null;
  const facts = {
    ...factsFromOrder(order, state.actions),
    preOrder: pre ? { stage: pre.released && pre.stage === 'going' ? 'released' as const : pre.stage ?? 'filling', release: pre.release ?? null } : null,
  };
  const statusLine = state.side === 'seller'
    ? sellerStatus({ ...facts, claimOpen: Boolean(order.paymentClaim && order.paymentClaim.decision === null) })
    : buyerStatus(facts);

  const placed = order.placedAt !== null;

  /*
   * Where this item stops riding its lot. From there the seller works it alone - dispatched, delivered - from
   * the item's own card, not by moving the lot.
   */
  const leaveAt = data.route ? itemLeaveIndex(data.route) : undefined;
  const leftLot = data.route && leaveAt !== undefined ? data.route.currentStep + 1 >= leaveAt : false;
  const seller = state.side === 'seller';
  /* The item card's row: calling the order off, and a dispute about anything on
     it - not on a checkout nobody else can see yet, nor before anything is at stake. */
  const canCancel = state.actions.includes('cancel');
  // Nor in the first days after paying: the seller gets those to accept, ship
  // or answer. A payment they turned down is disputable at once.
  const disputeFrom = placed && !nothingAtStake(order) && state.disputable.length === 0 ? disputeOpensAt(order) : null;
  const canDispute = placed && !nothingAtStake(order) && disputeFrom === null;

  /* The lot's route with the last mile on it, the position carried over. */
  const lotTrack = data.route ? withLastMile(data.route.steps) : null;
  const lotAt = data.route && lotTrack ? lotTrack.at(data.route.currentStep) : 0;
  /*
   * The rung the lot last moved this item to can be taken back from here, as
   * on the lot's own Tracking: only while the item still rides the lot, the
   * lot's move is the latest thing to move it, and there is a step of the
   * lot's own to go back to.
   */
  const lastMove = [...order.stageHistory].reverse().find((event) => typeof event.undoFrom === 'number');
  const lotBackTo = data.route && lotTrack && seller && !leftLot && !endedOf(order) && !data.route.waitingForLot
    && lastMove?.movedLot && lastMove.step && lotTrack.steps[lotAt]
    && stepNameKey(lastMove.step) === stepNameKey(lotTrack.steps[lotAt]!.name)
    && data.route.currentStep - 1 >= Math.max(0, lotOffset(data.route) - 1)
    ? data.route.currentStep - 1 : null;
  const lotLock = data.route && lotTrack
    ? Math.min(leaveAt !== undefined ? lotTrack.at(leaveAt) : lotTrack.steps.length, lotTrack.steps.findIndex((step) => step.trigger === 'dispatched'))
    : undefined;
  /* Before a lot: what happens alone, then the last mile, locked until a lot carries it there. */
  /* The stock before-lot route binds no button, though its last step has always been the warehouse tick. */
  const preSteps = data.preLot.steps.some((step) => step.trigger) || data.preLot.steps.length < 2
    ? data.preLot.steps
    : data.preLot.steps.map((step, index) => (index === data.preLot.steps.length - 1 ? { ...step, trigger: 'china_received' as const } : step));
  const preTrack = withLastMile(preSteps);

  return (
    <main className="page lp">
      {/* A checkout shows it beside "Choose how to buy" instead. */}
      {!seller && placed && <CreditChip storeId={order.sellerId} />}
      {/* Back to exactly where they came from - the list, its filters, and
          this order within it - rather than to the top of some list. Opened
          from anywhere that did not say (a notification, a shared link), a
          seller lands on their orders with this one in view. */}
      <BackBar onBack={() => (canGoBack() ? navigate(-1) : navigate(
        cameFrom ?? (state.side === 'seller' ? '/shop?tab=payments' : order.placedAt === null ? '/cart' : '/purchases'),
        { state: { focusOrder: order.id } },
      ))}>
        {state.side === 'seller' ? 'Order' : order.placedAt === null ? 'Checkout' : 'Your order'}
        {placed && <OrderCode id={order.id} className="backbar__code" />}
      </BackBar>

      {/* The item, as one card - the same card the cart shows it in, so the
          two screens read as one journey. Until the order is placed, the
          card itself says so; there is no second banner repeating it. */}
      <ItemCard heading="h1"
        to={data.listing ? `/listing/${data.listing.id}` : null}
        photo={data.listing?.photoUrl ?? null}
        name={order.itemName}
        eyebrow={placed ? (state.side === 'seller' ? 'Order' : 'Your order') : <><Svg name="cart" size={13} /> In your cart</>}
        meta={
          <span className="icard__party">
            <span className="icard__partywho">
              {state.side === 'seller' ? 'Sold to' : 'From'}{' '}
              {state.side === 'seller'
                ? <button type="button" className="buyername" onClick={() => setCustomerOpen(true)} aria-haspopup="dialog" aria-label={`About ${state.counterparty.name}`}>
                    <span className="buyername__text">{state.counterparty.name}</span>
                    <span className="buyername__go" aria-hidden="true"><Icon name="right" size={10} /></span>
                  </button>
                : <PersonLink bare party={state.counterparty} />}
            </span>
            <span className="icard__partysub">
              <LevelChip tag={state.counterparty?.level} />
              <span className="icard__partywhen">{timeAgo(order.createdAt)}</span>
            </span>
          </span>
        }
        facts={[
          { label: 'Total', value: formatMoney(orderTotalMinor(order), order.currency), tone: 'accent' },
          // Pieces picked from one listing are one line of quantity 1; count what was picked.
          { label: 'Qty', value: order.pieces?.length ? order.pieces.length * order.quantity : order.quantity },
          pre && !pre.released
            ? { label: 'Stock', value: <><Svg name="calendar" size={13} /> Pre-order</> }
            : { label: 'Stock', value: isDirect(order) ? <><Svg name="home" size={13} /> In hand</> : <><Svg name="ship" size={13} /> Import</>, tone: isDirect(order) ? 'ok' as const : undefined },
          { label: 'Status', value: !placed ? 'Not placed' : statusWord(order), tone: !placed ? 'warn' : order.status === 'pending_payment' && (order.paymentStatus === 'paid' || order.paymentStatus === 'claimed') ? 'ok' : statusTone(order.status) },
        ]}>
        {!placed && (
          <p className="icard__note">
            <b>Not placed yet.</b> Nothing is ordered until you choose how to buy below. The shop cannot see it until you do.
          </p>
        )}
        {order.affiliate && (seller
          ? <AffiliateOwed order={order} onDone={load} />
          : <ReferredBy party={{ name: order.affiliate.referrerName, handle: order.affiliate.referrerHandle }}
            offLabel={order.affiliate.buyerOffMinor ? formatMoney(order.affiliate.buyerOffMinor, order.currency) : null} />)}
        {/* What can be done to the order as a whole, in one row with the
            listing: calling it off, taking it to a manager, and the item. */}
        {(canCancel || canDispute || data.listing) && (
          <div className="icard__acts">
            {canCancel && (
              <button type="button" className="icard__act icard__act--danger" onClick={() => setCancelAsk((n) => n + 1)}>
                <Svg name="ban" size={15} /> Cancel order
              </button>
            )}
            {canDispute && (
              <button type="button" className="icard__act icard__act--warn" onClick={() => setDisputeAsk((n) => n + 1)}>
                <Svg name="shield" size={15} /> Dispute
              </button>
            )}
            {data.listing && (
              <Link to={`/listing/${data.listing.id}`} className="icard__act">
                <Svg name="open" size={15} /> View listing
              </Link>
            )}
          </div>
        )}
        {disputeFrom && !seller && (
          <p className="faint" style={{ margin: '6px 0 0' }}>
            The seller has until {formatDateOrdinal(disputeFrom)} to act on this order. If they have not by then, you can raise a dispute here.
          </p>
        )}
      </ItemCard>

      {!placed && full && <Urgency listing={full} />}

      {/* A dispute on record says itself, with its link, just below: the
          banner would only say it twice. */}
      {placed && statusLine && !(order.hold.state === 'disputed' && (order.hold.disputeId || (order.disputeLinks ?? []).length > 0))
        && <StatusBanner line={statusLine} />}

      {/* What to do about it comes before where it is: someone opening this
          screen with a payment to make should not have to scroll past a
          timeline to find the button. */}
      {placed && !seller && pre?.slip && !isStopped(order.status) && <SlipNotice orderId={order.id} slip={pre.slip} refundable={Boolean(pre.slipRefundable)} onDone={load} />}
      <ArrivalPanel state={state} onDone={load} onDispute={canDispute ? () => setDisputeAsk((n) => n + 1) : undefined}
        onConfirmed={() => setConfirmed(true)} />
      {confirmed && <OrderMomentSheet name="confirm" order={order} sellerName={seller ? null : state.counterparty.name}
        onClose={() => setConfirmed(false)} />}
      <OrderActions onDealMoved={() => setDealMoved(true)} state={state} onDone={load} preOrder={pre} cancelAsk={cancelAsk} />
      {acts.dialogs}
      {lotUndo.dialog}
      <OrderMoment data={data} state={state} />
      <CollectionPrompt state={state} />
      <DisputePanel state={state} raiseAsk={disputeAsk} />
      {/* Cover from the forwarder flying it, and a commission with an artist:
          what can be added to this item, by the people who would do it. */}
      <OrderServices orderId={order.id} onChanged={load} />

      {/* Where it goes: the buyer can send it elsewhere until it ships; the shop reads it to pack. */}
      {seller
        ? placed && <SellerShipTo order={order} name={state.counterparty.name} handle={state.counterparty.handle} onOpen={() => setCustomerOpen(true)} onDone={() => void load()} />
        : <ShipToPicker orderId={order.id} shipTo={order.shipTo} check={order.addressCheck ?? null} change={order.addressChange ?? null}
          offers={[...new Set((order.appliedOffers ?? []).filter((row) => TOGETHER_OFFER_KINDS.has(row.kind)).map((row) => row.label))]}
          locked={shipLocked(order)} sent={wasSent(order)} packing={Boolean(data.addressLocked) && !shipLocked(order)} chatHref={state.counterparty.handle ? `/messages/${encodeURIComponent(state.counterparty.handle)}` : null}
          onChanged={() => void load()} />}
      {customerOpen && seller && (
        <CustomerPopup buyerId={order.buyerId} storeId={order.sellerId} name={state.counterparty.name}
          shipTo={order.shipTo} onClose={() => setCustomerOpen(false)} />
      )}

      {/* The first thing a buyer asks, answered above the tabs: the promise and where the order stands against it. */}
      {placed && order.deliveryEta && <dl className="card card--pad orderpromise"><PromiseRow order={order} /></dl>}

      {placed && <div className="tabs">
        <button type="button" className={`tab${tab === 'tracking' ? ' is-on' : ''}`}
          onClick={() => setTab('tracking')}>
          Tracking
        </button>
        <button type="button" className={`tab${tab === 'details' ? ' is-on' : ''}`}
          onClick={() => setTab('details')}>
          Details
        </button>
      </div>}

      {/* Money an offer made owed back: the buyer chooses a refund or store
          credit, and the shop can offer more. Above both tabs, as it waits on
          somebody. */}
      {placed && state.side && (order.credits ?? []).filter((credit) => credit.origin === 'offer' && credit.status === 'choosing').map((credit) => (
        <OfferRefundChoice key={credit.id} orderId={order.id} creditId={credit.id} amountMinor={credit.amountMinor}
          offerMinor={credit.storeCreditOfferMinor ?? null} currency={order.currency} side={state.side!}
          shopName={state.side === 'buyer' ? state.counterparty.name : undefined} onDone={load}
          chatHref={state.counterparty.handle ? `/messages/${encodeURIComponent(state.counterparty.handle)}` : null} />
      ))}
      {placed && tab === 'tracking' && (
        <div className="stack">
          {/* Packed with the customer's other orders: one box, one AWB. */}
          {data.box && data.box.orders.length > 1 && (
            <p className="notice notice--info" style={{ margin: 0 }}>
              📦 <b>Packed in one box</b> with {data.box.orders.filter((entry) => entry.id !== order.id).map((entry) => entry.itemName).join(', ')}
              {' '}- {data.box.orders.length} orders, one parcel{order.shipment?.awb ? `, AWB ${order.shipment.awb}` : ''}.
            </p>
          )}

          {/* The lot's own ladder, in the seller's words, when there is a
              lot. An item waiting for one gets what has actually happened
              and a line saying what it is waiting for - not five hollow
              circles implying a journey nobody has booked. */}
          {data.awaitingLot || data.route ? (
            data.route ? (
              /* One ladder, not two.
               *
               * This used to draw the pre-lot template above the lot's
               * route, and the two overlap: both open with the order being
               * placed and the parcel reaching the China warehouse. The
               * result put the same event on screen twice in contradictory
               * states - ticked in the top ladder, hollow in the one below.
               * Once there is a lot, the lot's route is the whole
               * journey and the only thing worth drawing. */
              /* Which shipment it is in sits under the headline: for an item
                 bought into a lot that is the first thing its buyer wants,
                 and the ladder below is the answer to the second. */
              <TrackHero icon={endedOf(order) ? '🚫' : data.route.waitingForLot ? '⏳' : lotTrack!.steps[lotAt] ? stepEmoji(lotTrack!.steps[lotAt]!, lotAt) : '🚢'}
                now={endedOf(order)?.label ?? (data.route.waitingForLot ? 'Waiting for the lot to move' : (lotTrack!.steps[lotAt] ? renderStepText(lotTrack!.steps[lotAt]!.name, places ?? {}) : 'On its way'))}
                sub={<>
                  {/* "Lot - PO (Y5-6454) 🇩🇪 → 🇮🇳", with where the lot is at the far end of the same row. */}
                  <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ minWidth: 0 }}>
                      {lotTag(data.route.lotName, data.route.lotNumber)}
                      {' '}<span className="lotname__no">({lotNo(data.route.lotNumber)})</span>
                      {laneFlags(data.route) ? ` ${laneFlags(data.route)}` : ''}
                      {leftLot ? ' · now travelling on its own' : ''}
                    </span>
                    {data.route.lotPhase && !leftLot && <LotPhaseBadge phase={data.route.lotPhase} />}
                  </span>
                  {!endedOf(order) && order.status !== 'delivered' && (() => {
                    const left = daysLeftRange(lotTrack!.steps, Math.max(0, lotAt), shopDays?.steps);
                    return left && left.high > 0
                      ? <span style={{ display: 'block', marginTop: 6 }}><DaysChip range={{ ...left, low: Math.max(1, left.low) }} lead="About" /> to go</span>
                      : null;
                  })()}
                </>}
                done={lotAt + 1} total={lotTrack!.steps.length}>
                {order.shipment && <ShipmentChip shipment={order.shipment} />}
                <div className="trk__ladder">
                {/* With what the seller actually said along the way, hung
                    off the rung it happened at and dated - so a payment made
                    after the parcel reached the warehouse reads under the
                    warehouse tick, not above it. */}
                <Ladder brief vars={places} steps={lotTrack!.steps} current={lotAt}
                  history={data.order.stageHistory} days={shopDays?.steps} noteView={(event) => paymentNote(order, event)}
                  ended={endedOf(order)}
                  /* Only the seller is told who moves the tracking from here:
                     for the buyer it is one journey, whoever is pushing it. */
                  leaveAt={seller && leaveAt !== undefined ? lotTrack!.at(leaveAt) : undefined}
                  leaveNote={seller ? <span className="faint">From here, each item moves with its own buttons</span> : undefined}
                  actFor={(step, index, steps) => {
                    const own = acts.actFor(lotAt)?.(step, index, steps);
                    if (lotBackTo === null || index !== lotAt || stepTickKey(step)) return own;
                    return <>{lotUndo.button(renderStepText(step.name, places ?? {}), lotBackTo)}{own}</>;
                  }}
                  lockFrom={lotLock !== undefined && lotLock >= 0 ? lotLock : undefined}
                  waitingFor={data.route.waitingForLot ? WAITING_FOR_LOT : null}
                  /* The lot is where a seller's next question leads - change
                     it, or go and move it on - so the answers sit on the lot
                     itself rather than on a screen they have to go and find.
                     Only on the lot it is in now: the earlier ones are
                     history, and history is not a control. */
                  lotAction={state.side === 'seller'
                    ? (event) => (event.enteredAt === latestLotAt ? (
                        <span className="ladder__lot-acts">
                          <button type="button" className="ladder__act"
                            onClick={() => setChanging(true)}>
                            Change lot
                          </button>
                          {/* Once the item has left its lot, moving the lot
                              moves nothing for it - the item's own card does. */}
                          {!leftLot && (
                            <Link className="ladder__act ladder__act--move"
                              to={`/shop?tab=lots&lot=${encodeURIComponent(data.route!.lotId)}&view=tracking&focus=move`}>
                              Record progress to the lot
                            </Link>
                          )}
                        </span>
                      ) : null)
                    : undefined} />
                </div>
                {/* The customer's box, as on the lot's orders: once the item is
                    worked on its own, their other orders here pack and go with it. */}
                {seller && (leftLot || leaveAt === undefined) && acts.boxPanel(lotTrack!.steps, lotAt)}
              </TrackHero>
            ) : (
              <TrackHero icon={endedOf(order) ? '🚫' : '⏳'}
                now={endedOf(order)?.label ?? renderStepText(data.preLot.steps[data.preLot.currentStep]?.name ?? 'Ordered', places ?? {})}
                sub="Not in a shipment lot yet — the rest of the journey appears once it is."
                done={data.preLot.currentStep + 1} total={preTrack.steps.length + 1}>
                <div className="trk__ladder">
                  <Ladder brief vars={places} steps={preTrack.steps} current={data.preLot.currentStep}
                    history={data.order.stageHistory} days={shopDays?.steps} noteView={(event) => paymentNote(order, event)}
                    ended={endedOf(order)}
                    /* Only its own steps have buttons before a lot: the last mile
                       is drawn, locked, and waits for one. */
                    actFor={(step, index) => (index < preSteps.length
                      ? acts.actFor(data.preLot.currentStep)?.(step, index, preSteps) : null)}
                    lockFrom={data.preLot.steps.length}
                    waitingFor={data.preLot.waitingForLot ? WAITING_FOR_A_LOT : null} />
                </div>
                {/* The seller's one missing step before the journey can go on,
                    under the steps it unlocks. */}
                {seller && !endedOf(order) && (
                  <button type="button" className="lot-alert lot-alert--wide" onClick={() => setChanging(true)}
                    aria-label="Not in a lot yet - add this order to a lot">
                    <span className="lot-alert__icon" aria-hidden="true">!</span>
                    <span className="lot-alert__text"><b>Not in a lot yet</b> · Add it to a lot to unlock the rest of the journey</span>
                    <Icon name="right" size={14} />
                  </button>
                )}
                {/* The buyer's side of the same gap: they cannot file it, but
                    they can ask the shop to, with the order already attached. */}
                {!seller && !endedOf(order) && state.counterparty.handle && (
                  <button type="button" className="lot-alert lot-alert--wide" onClick={() => setAsking(true)}
                    aria-label="Not in a lot yet - ask the shop to put it in one">
                    <span className="lot-alert__icon" aria-hidden="true">!</span>
                    <span className="lot-alert__text">
                      <b>Not in a lot yet</b> · Ask {state.counterparty.name} to put it in a lot so you can track it end to end
                    </span>
                    <Icon name="right" size={14} />
                  </button>
                )}
              </TrackHero>
            )
          ) : (
            /* In hand: no lot and no warehouse - the seller's shelf, a
               courier, and the buyer's door. */
            <DirectTrack order={order} actFor={acts.actFor(-1)} noteView={(event) => paymentNote(order, event)} />
          )}
          {!endedOf(order) && <ShareTracking orderId={order.id} itemName={order.itemName} seller={seller} />}
        </div>
      )}

      {/* Photos of this very piece on its way. The buyer gets the ones the
          shop chose to share; the shop sees them all and chooses here too. */}
      {placed && tab === 'tracking' && (seller || (order.photos ?? []).length > 0) && (
        <section className="card card--pad stack trk-photos">
          <h2 className="trk-photos__title">
            {seller ? 'Photos of this order' : 'Photos of your item'}
            <InfoTip label="About these photos">
              {seller
                ? 'Taken by you or your crew. Tap Buyer on a photo to show it on the buyer’s timeline.'
                : 'From the shop, as your item made its way to you.'}
            </InfoTip>
          </h2>
          {seller ? (
            <OrderPhotos orderId={order.id} photos={order.photos ?? []} seller
              onChange={(photos) => { setData((current) => current && { ...current, order: { ...current.order, photos } }); void load(); }} />
          ) : (
            <OrderPhotos orderId={order.id} photos={order.photos ?? []} readOnly onChange={() => {}} />
          )}
        </section>
      )}

      {placed && tab === 'details' && (
        <div className="detail">
          <div className="card card--pad stack">
            <div className="row row--between">
              <span className="muted">Total</span>
              <span className="detail__price" style={{ fontSize: 'var(--t-lg)' }}>
                {formatMoney(orderTotalMinor(order), order.currency)}
              </span>
            </div>
            {(order.shippingMinor !== undefined || (order.appliedOffers?.length ?? 0) > 0 || (order.offerRules?.length ?? 0) > 0 || (order.loyaltyOffMinor ?? 0) > 0) && (
              <PriceBreakdown goodsMinor={order.unitPriceMinor * order.quantity} shippingMinor={order.shippingMinor} shippingLater={shippingNotYetDueMinor(order) > 0} quantity={order.quantity} pieces={order.pieces}
                discountMinor={order.offerDiscountMinor} applied={order.appliedOffers} rules={order.offerRules}
                loyalty={order.loyaltyApplied} totalMinor={orderTotalMinor(order)} currency={order.currency} />
            )}
            {(order.offerBalanceDueMinor ?? 0) > 0 && (
              <p className="offr-warn">
                {state.side === 'seller'
                  ? `The price went up after they paid - an offer ended or something was added - so ${formatMoney(order.offerBalanceDueMinor!, order.currency)} more is due.`
                  : `The price went up after you paid - an offer ended or something was added - so ${formatMoney(order.offerBalanceDueMinor!, order.currency)} more is now due.`}
              </p>
            )}
            {state.offerImpact && state.offerImpact.extraMinor > 0 && (
              <p className="offr-warn">
                Offer terms: this order is part of {state.offerImpact.lost.join(', ')}. If it is cancelled or called off,
                {state.side === 'seller' ? ' the buyer pays' : ' you pay'} {formatMoney(state.offerImpact.extraMinor, order.currency)} more
                on the other items, because the offer ends.
              </p>
            )}
            <dl style={{ margin: 0 }}>
              <div className="kv"><dt>Quantity</dt><dd>{order.quantity}</dd></div>
              <div className="kv"><dt>Condition</dt><dd>{order.condition}</dd></div>
              <div className="kv">
                <dt>Payment</dt>
                <dd>{shippingOwedMinor(order) > 0 ? 'Goods paid, shipping due' : PAYMENT_WORD[order.paymentStatus] ?? order.paymentStatus}</dd>
              </div>
              <div className="kv"><dt>Buyer Protection</dt><dd>{HOLD_WORD[order.hold.state] ?? order.hold.state}</dd></div>
              {liveAddOns(order).map((addOn) => (
                <div key={addOn.id} className="kv"><dt>🛡 {addOn.planName}</dt><dd>{formatMoney(addOn.premiumMinor, order.currency)}</dd></div>
              ))}
              {data.estimatedDispatchAt && (
                <div className="kv"><dt>Est. dispatch</dt><dd>{formatDate(data.estimatedDispatchAt)}</dd></div>
              )}
            </dl>

            {data.trackingReference ? (
              <div>
                <span className="faint">Tracking reference</span>
                <div className="mono" style={{ marginTop: 4 }}>{data.trackingReference}</div>
              </div>
            ) : (
              <p className="faint">No tracking reference yet. It appears once the seller dispatches.</p>
            )}

            {data.listing && (
              <Link to={`/listing/${data.listing.id}`} className="order-product">
                {data.listing.photoUrl
                  ? <img loading="lazy" decoding="async" src={data.listing.photoUrl} alt="" className="order-product__thumb" />
                  : <span className="order-product__thumb order-product__thumb--none" aria-hidden="true" />}
                <span className="order-product__body">
                  <span className="order-product__name">{data.listing.title}</span>
                  <span className="faint">View item</span>
                </span>
              </Link>
            )}
          </div>

          <aside className="stack">
            <PaymentHistory order={order} side={state.side} />

            {/* Only while it is actually held. On a finished order this was still
                explaining a hold that had already been released. */}
            {order.hold.state === 'held' && (
              <p className="notice notice--info">
                Figmark is holding this, and passes it to the seller
                when you confirm delivery — or on its own{' '}
                {order.hold.autoReleaseAt
                  ? <>on <strong>{formatDate(order.hold.autoReleaseAt)}</strong></>
                  : `${state.autoReleaseDays} days after it is dispatched to you`}{' '}
                if you neither confirm nor dispute it.
              </p>
            )}
            {order.hold.state === 'released' && order.completedAt && (
              <p className="notice notice--ok">
                Payment released to the seller on {formatDate(order.completedAt)}.
              </p>
            )}
          </aside>
        </div>
      )}

      {asking && state.counterparty.handle && (
        <AskShopDialog order={order} shopName={state.counterparty.name} shopHandle={state.counterparty.handle}
          onClose={() => setAsking(false)} />
      )}
      {changing && (
        /* Adding and moving are one picker, the same as the orders list's. */
        <FileIntoLot rows={[order]}
          from={data.route ? { id: data.route.lotId, name: lotTag(data.route.lotName, data.route.lotNumber) } : undefined}
          onClose={() => setChanging(false)}
          onDone={(said) => { setChanging(false); toast(said, 'ok'); void load(); }} />
      )}
    </main>
  );
}

/** What a buyer most often wants to say about an order still waiting for a lot. */
const ASK_SHOP_PRESETS = [
  'Could you put my order in a shipment lot? I would like to track it end to end.',
  'Any update on when my order will be added to a lot?',
  'Has my item been ordered from the supplier yet?',
  'Is the delivery date still on track?',
] as const;

/**
 * The buyer asks the shop about an order not in a lot yet: a ready line to
 * pick, or their own words. It goes to the chat with the order attached, so
 * the shop has the reference to hand and opens the order in one tap.
 */
function AskShopDialog({ order, shopName, shopHandle, onClose }: {
  order: Order;
  shopName: string;
  shopHandle: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const [picked, setPicked] = useState<string>(ASK_SHOP_PRESETS[0]);
  const [own, setOwn] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const writing = picked === '';
  const text = (writing ? own : picked).trim();

  async function send() {
    if (!text || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const quantity = order.quantity > 1 ? ` ×${order.quantity}` : '';
      await api.messageAboutOrder(shopHandle, `${text}\n\nOrder: ${order.itemName}${quantity} · ref ${order.id}`, order.id);
      toast(`Sent to ${shopName}. Their reply comes to your messages.`);
      onClose();
    } catch (err) {
      setProblem(err instanceof ApiRequestError ? err.message : 'Could not send that. Try again.');
      setBusy(false);
    }
  }

  return (
    <Modal title={`Message ${shopName}`} onClose={onClose}>
      <div className="form">
        <p className="muted" style={{ margin: 0 }}>
          About <b>{order.itemName}{order.quantity > 1 ? ` ×${order.quantity}` : ''}</b>. The order goes with your message,
          so {shopName} can open it straight away.
        </p>
        <div className="askshop__presets" role="radiogroup" aria-label="Pick a message">
          {ASK_SHOP_PRESETS.map((line) => (
            <button key={line} type="button" role="radio" aria-checked={picked === line}
              className={`askshop__preset${picked === line ? ' is-on' : ''}`} onClick={() => setPicked(line)}>
              {line}
            </button>
          ))}
          <button type="button" role="radio" aria-checked={writing}
            className={`askshop__preset${writing ? ' is-on' : ''}`} onClick={() => setPicked('')}>
            ✍️ Write my own
          </button>
        </div>
        {writing && (
          <label className="field">
            <span>Your message</span>
            <textarea value={own} onChange={(event) => setOwn(event.target.value)} rows={3} maxLength={1000} autoFocus={HAS_KEYBOARD}
              placeholder="Hi! Just checking on my order…" />
          </label>
        )}
        {problem && <ErrorNotice message={problem} />}
        <button type="button" className="btn btn--block" disabled={busy || !text} onClick={() => void send()}>
          {busy ? 'Sending…' : 'Send message'}
        </button>
      </div>
    </Modal>
  );
}

/**
 * Move this one item into a different lot, and say why.
 *
 * The note is on the same event as the move rather than beside it, because
 * "moved to the next run" and "the airline bumped us" are one thing that
 * happened: a buyer reading two rows would wonder what the other one was.
 */
/**
 * The delivery time this order was bought with, the last day it covers, and
 * how the order stands against it - the same reading the shop's on-time rate
 * is made from, so both sides see the number's working.
 */
function PromiseRow({ order }: { order: Order }) {
  const due = dueBy(order);
  const state = punctuality(order);
  const off = daysAgainstPromise(order);
  const note = state === 'on_time' ? 'Arrived on time'
    : state === 'late' ? `Arrived ${off} day${off === 1 ? '' : 's'} late`
      : state === 'overdue' ? `${off} day${off === 1 ? '' : 's'} past the promise`
        : state === 'pending' && off != null ? `${-off} day${off === -1 ? '' : 's'} left` : null;
  return (
    <dl className="kv">
      <dt>Promised delivery</dt>
      <dd>
        {etaLabel(order.deliveryEta)}{order.etaFromAt ? ' after the release' : ''}{due ? ` · by ${formatDate(due)}` : ''}{' '}
        {note && <span className={`badge ${state === 'on_time' || state === 'pending' ? 'badge--ok' : 'badge--warn'}`} style={{ marginLeft: 6 }}>{note}</span>}
      </dd>
    </dl>
  );
}

/**
 * What this person may do to this order, and nothing they may not.
 *
 * The list comes from the server rather than being re-derived here, so a button
 * can never appear for something the API is about to refuse.
 */
/**
 * The release moved later after this order was placed: the new delivery date,
 * and - where the seller allows it - a one-tap refund instead.
 */
function SlipNotice({ orderId, slip, refundable, onDone }: {
  orderId: string; slip: NonNullable<OrderPreOrder['slip']>; refundable: boolean; onDone: () => Promise<void>;
}) {
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function refund() {
    setBusy(true);
    setError(null);
    try {
      await api.slipRefund(orderId);
      toast('Order cancelled - the seller owes you a refund.', 'ok');
      setAsking(false);
      await onDone();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not ask for the refund.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card card--pad stack slipnote" role="status">
      <p className="slipnote__head">📅 <b>The release moved{slip.now ? ` to ${slip.now}` : ' later'}</b>{slip.was ? <span className="faint"> (was {slip.was})</span> : null}</p>
      {slip.dueBy && <p className="slipnote__due">New delivery date: <b>by {formatDate(slip.dueBy)}</b></p>}
      {refundable ? (
        asking ? (
          <div className="stack">
            <p style={{ margin: 0 }}>Your order is cancelled and anything you paid goes on the seller&apos;s Refunds list. Your spot goes to someone else.</p>
            {error && <ErrorNotice message={error} />}
            <span className="row" style={{ flexWrap: 'wrap' }}>
              <button type="button" className="btn btn--danger" disabled={busy} onClick={() => void refund()}>{busy ? 'Asking…' : 'Yes, refund me'}</button>
              <button type="button" className="btn btn--quiet" disabled={busy} onClick={() => setAsking(false)}>Keep my order</button>
            </span>
          </div>
        ) : (
          <button type="button" className="btn btn--ghost" style={{ justifySelf: 'start' }} onClick={() => setAsking(true)}>
            I&apos;d like a refund instead
          </button>
        )
      ) : <p className="faint" style={{ margin: 0 }}>Happy to wait? Nothing to do - your order carries on.</p>}
    </section>
  );
}

/** Statuses whose plain name is too long for the facts grid. */
const STATUS_SHORT: Record<Order['status'], string> = {
  pending_payment: 'Awaiting payment',
  confirmed: 'Accepted',
  in_fulfilment: 'Being prepared',
  shipped: 'On its way',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
  rejected: 'Declined',
  payment_reversal_pending: 'Refund due',
  cancelled_reversed: 'Refunded',
  dispute_raised: 'In dispute',
};

const PAYMENT_WORD: Record<Order['paymentStatus'], string> = {
  unpaid: 'Not paid yet',
  claimed: 'Paid, waiting for the seller to confirm',
  partially_paid: 'Part paid',
  paid: 'Paid',
  refunded: 'Refunded',
};

const HOLD_WORD: Record<Order['hold']['state'], string> = {
  none: 'Not held',
  held: 'Held by Figmark',
  released: 'Released to the seller',
  refunded: 'Refunded to the buyer',
  disputed: 'Disputed',
};

/**
 * The order's status in a word or two. An order the buyer has paid but the
 * seller has not yet accepted is still `pending_payment` underneath; it must
 * not read "awaiting payment" to someone who just paid.
 */
function statusWord(order: Order): string {
  if (order.status === 'pending_payment') {
    if (order.paymentStatus === 'paid') return order.accepted ? 'Paid' : 'Paid, awaiting seller';
    if (order.paymentStatus === 'claimed') return 'Payment sent';
    if (order.paymentStatus === 'partially_paid') return 'Part paid';
    return order.accepted ? 'Accepted, awaiting payment' : 'Awaiting payment';
  }
  return STATUS_SHORT[order.status] ?? order.status.replace(/_/g, ' ');
}

function OrderActions({ state, onDone, onDealMoved, preOrder = null, cancelAsk = 0 }: {
  /** The shop edited the private deal this checkout is for. */
  onDealMoved: () => void;
  state: OrderState; onDone: () => Promise<void>; preOrder?: OrderPreOrder | null;
  /** Counts the header's Cancel order presses: each opens the cancel panel here. */
  cancelAsk?: number;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // An unpaid order is a checkout, so it is always shown as one: how to pay is
  // the only decision on the screen, with no button in front of it.
  const paying = state.actions.includes('pay');
  const [settling, setSettling] = useState(false);
  const [disputing, setDisputing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  useEffect(() => {
    if (cancelAsk === 0) return;
    setCancelling(true);
    // The panel opens below the fold on a phone: bring it up to where the press was.
    requestAnimationFrame(() => document.getElementById('cancel-order')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  }, [cancelAsk]);
  const [reversing, setReversing] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [closing, setClosing] = useState(false);
  // The fee for disputing a reversal, shown before it is paid - never taken on one tap.
  const [disputeFee, setDisputeFee] = useState<{ feeMinor: number; currency: string } | null>(null);
  // The action that just went through, for the moment that marks it (see OrderMomentSheet).
  const [moment, setMoment] = useState<string | null>(null);
  const toast = useToast();
  // Money steps cannot be taken back, so each asks once before it goes.
  const { confirm, dialog: confirmDialog } = useConfirm();

  const { order, actions } = state;

  /** The seller's "the money is in my account": once said, the order goes ahead and it cannot be taken back. */
  async function acceptClaim(body: { accept: boolean; reason?: string }) {
    if (body.accept) {
      const claim = order.paymentClaim;
      const towards = claim?.amountMinor ?? orderTotalMinor(order);
      // What left the buyer's account, which is what the seller looks for in theirs.
      const claimed = Math.max(claim?.batchTotalMinor ?? 0, towards + (claim?.excessMinor ?? 0));
      const sure = await confirm({
        title: `Is ${formatMoney(claimed, order.currency)} in your account?`,
        body: 'Check your bank or UPI app first. Confirming tells the buyer you were paid and moves the order on to shipping - it cannot be undone.',
        action: 'Yes, I received it',
      });
      if (!sure) return;
    }
    await run('settle', () => api.settleClaim(order.id, body));
  }

  async function askDisputeFee() {
    setError(null);
    try {
      const body = await api.communityManagers(order.sellerId);
      setDisputeFee({ feeMinor: body.feeMinor, currency: body.currency });
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load the dispute fee.');
    }
  }

  async function run(name: string, fn: () => Promise<unknown>) {
    setBusy(name);
    setError(null);
    try {
      await fn();
      await onDone();
      setSettling(false);
      setDisputing(false);
      setCancelling(false);
      setReversing(false);
      setRejecting(false);
      // The big moments get a sheet of their own; the rest a quiet line.
      if (name === 'claim' || name === 'confirm') setMoment(name);
      else if (DONE_WORDS[name]) {
        haptic('success');
        toast(DONE_WORDS[name]!);
      }
    } catch (err) {
      haptic('error');
      setError(err instanceof ApiRequestError ? err.message : 'That did not work.');
      // Repriced or sold out while the checkout was open: show it as it is
      // now, so the next press is on a total the buyer has actually seen.
      if (err instanceof ApiRequestError && (err.code === 'price_changed' || err.code === 'unavailable')) {
        await Promise.resolve(onDone()).catch(() => {});
      }
    } finally {
      setBusy(null);
    }
  }

  /*
   * Whether this card has anything in it.
   *
   * Derived from the buttons the card can actually draw rather than from a
   * hand-kept list of actions to ignore, because the two can drift. Adding an
   * action without a button can no longer produce an empty rounded rectangle.
   */
  // Asked to confirm details they never added: adding them comes first. Unknown until read.
  const asksRefundDetails = actions.includes('confirm_reversal_details');
  const [hasRefundDetails, setHasRefundDetails] = useState(true);
  useEffect(() => {
    if (!asksRefundDetails) return;
    void api.reversalDetails().then((found) => setHasRefundDetails(Boolean(found.reversalDetails))).catch(() => undefined);
  }, [asksRefundDetails]);

  const DRAWN_HERE = [
    'pay', 'settle_claim', 'dispute', 'pay_more', 'reject', 'cancel', 'close',
    'submit_reversal', 'confirm_reversal_details', 'ack_reversal', 'raise_dispute', 'ack_credit_refund',
  ] as const;
  const returned = (order.credits ?? []).filter((credit) => credit.status === 'refund_pending' && credit.pendingRefund);
  const returnedMinor = returned.reduce((sum, credit) => sum + (credit.pendingRefund?.amountMinor ?? 0), 0);
  // Paid over the price only: a cancelled order's money goes back through its reversal.
  const openCreditMinor = (order.credits ?? [])
    .filter((credit) => credit.status === 'open' && (credit.origin ?? 'overpaid') === 'overpaid')
    .reduce((sum, credit) => sum + creditLeft(credit), 0);
  /* While the buyer is asked whether it arrived, the arrival card carries the
     dispute too: this card does not offer a second one. */
  const drawn = actions.filter((action) => (DRAWN_HERE as readonly string[]).includes(action)
    && !(action === 'dispute' && actions.includes('confirm')));
  const nothingToDo = drawn.length === 0;
  const onlyCancel = actions.includes('cancel') && drawn.length === 1;

  return (
    <div className="stack" style={{ marginBottom: 20 }}>
      {confirmDialog}
      {moment && <OrderMomentSheet name={moment} order={order} sellerName={state.side === 'buyer' ? state.counterparty.name : null}
        onClose={() => setMoment(null)} />}
      {/* Only the held payment is simulated. A direct sale is real money that
          genuinely left the buyer's account — Figmark simply had no part in it,
          which the checkout says in its own words. Claiming otherwise here
          would tell somebody who has actually paid that they have not. */}

      {/* Before it is paid; once paid it rides on the protection line below. */}
      {state.simulatedPayment && order.protection != null
        && order.paymentStatus !== 'paid' && order.paymentStatus !== 'refunded' && (
        <p className="notice notice--warn">
          The Buyer Protection hold is simulated while no provider is connected — nothing is charged.
        </p>
      )}

      {/* A claimed payment is the one state where each side is waiting on a
          different thing, so each is told which. */}
      {order.paymentStatus === 'claimed' && (
        <p className="notice notice--purple">
          {order.status === 'cancelled'
            ? state.side === 'buyer'
              ? 'You had told the seller you paid. If the money reached them, they confirm it here and it becomes a refund they owe you.'
              : 'The buyer had said they paid before this was cancelled. Check your own account: if it arrived, confirm it so it is refunded.'
            : state.side === 'buyer'
              ? 'You have told the seller you paid. They confirm it landed in their account before this moves — nothing else is needed from you.'
              : 'The buyer says they have paid. Check your own account, then say whether it arrived.'}
        </p>
      )}

      {/* A denied payment is said once, in the status banner above, with the seller's own words. */}

      {/* What protection did or did not buy, once the choice has been made. */}
      {(order.paymentStatus === 'paid' || order.paymentStatus === 'refunded') && (
        order.protection ? (
          <p className="notice notice--ok notice--line">
            <span>
              🛡 Held by <strong>Figmark</strong> ·{' '}
              <strong>{order.protection.managerName ?? 'a community manager'}<ManagerMark id={order.protection.managerId} /></strong>{' '}
              · {formatMoney(order.protection.feeMinor, order.currency)} fee
              {order.protection.refundedAt && ' (refunded)'}
              {/* Only the held payment is simulated. A direct sale is real money
                  that genuinely left the buyer's account. */}
              {state.simulatedPayment && <span className="badge badge--warn notice__tag">Simulated</span>}
            </span>
            <InfoTip label="How Buyer Protection works">
              Figmark holds the payment with {order.protection.managerName ?? 'a community manager'} assigned.
              Either side can open a dispute: they decide it, and release the money once all three of you agree.
              {state.simulatedPayment && ' The hold is simulated while no payment provider is connected — nothing is charged.'}
            </InfoTip>
          </p>
        ) : (
          <p className="notice notice--info notice--line">
            <span>Paid directly · not protected</span>
            <InfoTip label="What paying directly means">
              Paid without protection, so the money went straight to the seller. There is nobody holding
              anything if this goes wrong.
            </InfoTip>
          </p>
        )
      )}


      {/* Cancel order is pressed from the item card's row at the top. */}

      {/* An overpayment waiting on the seller: said here, on the order it
          came from, not only on the shop's Refunds screen. */}
      {actions.includes('refund_credit') && openCreditMinor > 0 && (
        <p className="notice notice--warn" style={{ margin: 0 }}>
          💰 The buyer paid <b>{formatMoney(openCreditMinor, order.currency)}</b> more than was owed. Send it back, or
          keep it as credit for their next order: <Link to="/shop?tab=refunds">open Refunds</Link>.
        </p>
      )}

      {!nothingToDo && !(onlyCancel && !cancelling) && (
        <div className="card card--pad stack">
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {actions.includes('pay_more') && (
              <Link to={`/purchases?pay=${encodeURIComponent(order.id)}`} className="btn btn--lg">
                {shippingOwedMinor(order) > 0
                  ? <>📦 Pay {formatMoney(shippingOwedMinor(order), order.currency)} shipping</>
                  : <>💳 Pay more · {formatMoney(orderMoney(order).outstandingMinor, order.currency)} left</>}
              </Link>
            )}
            {actions.includes('settle_claim') && !settling && (
              <button className="btn btn--lg" onClick={() => setSettling(true)}>
                Did this payment arrive?
              </button>
            )}
            {/* "I received it" lives in the arrival card below, beside
                "Not received yet" and the dispute: one place to answer. */}
            {actions.includes('dispute') && !disputing && !actions.includes('confirm') && (
              <button className="btn btn--quiet" onClick={() => setDisputing(true)}>
                Something is wrong
              </button>
            )}
            {actions.includes('reject') && !rejecting && (
              <button type="button" className="btn btn--danger" disabled={busy !== null}
                onClick={() => setRejecting(true)}>
                {order.paymentClaim?.decision === 'denied' ? '❌ Close and put back on sale' : '❌ Reject'}
              </button>
            )}
            {actions.includes('close') && !closing && (
              <button type="button" className="btn btn--quiet" disabled={busy !== null}
                onClick={() => setClosing(true)}>
                🔒 Close the order
              </button>
            )}
            {/* A payment still to be answered on a cancelled order comes first: if it arrived, it goes back too. */}
            {(actions.includes('submit_reversal') || actions.includes('request_reversal_details'))
              && !(order.status === 'payment_reversal_pending' && actions.includes('settle_claim')) && !reversing && (
              <button className="btn btn--lg" onClick={() => setReversing(true)}>
                ↩️ Payment reversal
              </button>
            )}
            {actions.includes('confirm_reversal_details') && !hasRefundDetails && (
              <Link className="btn btn--lg" to="/wallet?tab=details">Add your payment details</Link>
            )}
            {actions.includes('confirm_reversal_details') && hasRefundDetails && (
              <button className="btn btn--lg" disabled={busy !== null}
                onClick={() => void run('confirm-details', () => api.confirmReversalDetails(order.id))}>
                {busy === 'confirm-details' ? 'Sending…' : "I've Updated My Payment Details"}
              </button>
            )}
            {actions.includes('ack_reversal') && (
              <span className="row" style={{ flexWrap: 'wrap' }}>
                <button className="btn btn--lg" disabled={busy !== null}
                  onClick={() => void run('ack', () => api.ackReversal(order.id, true))}>
                  {busy === 'ack' ? 'Sending…' : 'Payment Received'}
                </button>
                <button className="btn btn--quiet" disabled={busy !== null}
                  onClick={() => void run('ack-no', () => api.ackReversal(order.id, false))}>
                  Payment Not Received
                </button>
              </span>
            )}
            {actions.includes('ack_credit_refund') && (
              <div className="claimcard__ask">
                <p style={{ margin: 0 }}>
                  ↩️ The seller says they refunded{' '}
                  <b>{formatMoney(returnedMinor, order.currency)}</b>
                  {returned[0]?.pendingRefund?.reference ? ` (reference ${returned[0].pendingRefund.reference})` : ''}.
                  Did it reach you?
                </p>
                <span className="row" style={{ flexWrap: 'wrap' }}>
                  <button className="btn btn--ok" disabled={busy !== null}
                    onClick={() => void run('credit-yes', () => api.ackCreditRefund(order.id, true))}>
                    {busy === 'credit-yes' ? 'Sending…' : '✅ Received'}
                  </button>
                  <button className="btn btn--danger" disabled={busy !== null}
                    onClick={() => void run('credit-no', () => api.ackCreditRefund(order.id, false))}>
                    {busy === 'credit-no' ? 'Sending…' : '❌ Not received'}
                  </button>
                </span>
              </div>
            )}
            {actions.includes('raise_dispute') && !disputeFee && (
              <button className="btn btn--danger" disabled={busy !== null} onClick={() => void askDisputeFee()}>
                Raise a Dispute
              </button>
            )}
            {actions.includes('raise_dispute') && disputeFee && (
              <div className="claimcard__ask">
                <p style={{ margin: 0 }}>
                  A community manager Figmark assigns hears it with both of you.{' '}
                  {disputeFee.feeMinor > 0 ? <>The dispute fee is <b>{formatMoney(disputeFee.feeMinor, disputeFee.currency)}</b>; while
                  no payment provider is connected it is recorded against you, not charged.</> : 'There is nothing to pay.'}
                </p>
                <DirectDealNote />
                <span className="row" style={{ flexWrap: 'wrap' }}>
                  <button className="btn btn--danger" disabled={busy !== null}
                    onClick={() => void run('dispute-reversal', () => api.raiseDispute(order.id))}>
                    {busy === 'dispute-reversal' ? 'Raising…' : disputeFee.feeMinor > 0 ? `Raise dispute · ${formatMoney(disputeFee.feeMinor, disputeFee.currency)} fee recorded` : 'Raise dispute'}
                  </button>
                  <button className="btn btn--quiet" disabled={busy !== null} onClick={() => setDisputeFee(null)}>Back</button>
                </span>
              </div>
            )}
          </div>

          {rejecting && (
            <RejectOrder
              order={order}
              busy={busy === 'reject'}
              onReject={(reason) => run('reject', () => api.rejectOrder(order.id, reason))}
              onClose={() => setRejecting(false)}
            />
          )}

          {closing && (
            <CloseOrder
              order={order}
              busy={busy === 'close'}
              onCloseOrder={(reason) => run('close', () => api.closeOrder(order.id, reason))}
              onClose={() => setClosing(false)}
            />
          )}

          {cancelling && (
            <div id="cancel-order"><CancelOrder
              order={order}
              preOrder={Boolean(preOrder)}
              impact={state.offerImpact ?? null}
              busy={busy}
              onCancel={(body) => run('cancel', () => api.cancelOrder(order.id, body))}
              onClose={() => setCancelling(false)}
            /></div>
          )}

          {reversing && (
            <ReversalPanel
              order={order}
              buyerHasReversalDetails={state.buyerHasReversalDetails}
              buyerDetails={state.buyerReversalDetails ?? null}
              busy={busy}
              onRequestDetails={(message) => run('request-details', () => api.requestReversalDetails(order.id, message))}
              onSubmit={(body) => run('submit-reversal', () => api.submitReversal(order.id, body))}
              onClose={() => setReversing(false)}
            />
          )}

          {paying && (
            <BuyPanel
              order={order}
              preOrder={preOrder}
              busy={busy}
              onDealMoved={onDealMoved}
              onPaid={(body) => run('claim', () => api.claimPayment(order.id, body))}
            />
          )}

          {settling && (
            <SettleClaim
              order={order}
              busy={busy === 'settle'}
              onCancel={() => setSettling(false)}
              onAnswer={(body) => acceptClaim(body)}
            />
          )}

          {disputing && (
            <DisputeForm
              side={state.side ?? 'buyer'}
              busy={busy === 'dispute'}
              onCancel={() => setDisputing(false)}
              onOpen={(body) => run('dispute', () => api.openDispute(order.id, body))}
            />
          )}

          {error && <ErrorNotice message={error} />}
        </div>
      )}

      {/* Only once a review can be written: a delivery the buyer has not
          confirmed yet asks "Did it arrive?" first, never for stars. */}
      {order.completedAt && !isOpenUnpaid(order) && (state.myReview || actions.includes('review'))
        && <ReviewPanel state={state} onDone={onDone} />}
      {order.completedAt && state.side === 'buyer' && buyerSettled(order) && <UnboxingPanel order={order} onDone={onDone} />}
    </div>
  );
}

/**
 * On its way or delivered, and waiting on the buyer's word: how long until it
 * closes on its own, the buyer's "Not received yet", and a dispute for either
 * side. The buyer is asked to say whether it arrived; the seller sees how
 * long it has been and whether the buyer said it has not come.
 */
function ArrivalPanel({ state, onDone, onDispute, onConfirmed }: {
  state: OrderState;
  onDone: () => Promise<void>;
  onDispute?: () => void;
  /** "I received it" went through: the page shows its moment and the review. */
  onConfirmed?: () => void;
}) {
  const [busy, setBusy] = useState<'confirm' | 'not' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { order, actions } = state;
  const seller = state.side === 'seller';
  const canConfirm = !seller && actions.includes('confirm');
  const onItsWay = order.status === 'shipped' || order.status === 'delivered';
  const waiting = onItsWay && !order.receivedAt && (order.hold.state === 'held' || awaitingBuyerConfirm(order));
  if (!waiting && !canConfirm) return null;
  const closes = state.closesAt ?? null;
  const left = closes ? Math.max(1, daysLeft(closes)) : null;
  const sentAt = order.checkpoints?.dispatched ?? order.checkpoints?.delivered ?? null;
  const sinceSent = sentAt ? daysSince(sentAt) : null;
  const said = order.notReceived ?? [];
  const lastSaid = said[said.length - 1] ?? null;
  const other = state.counterparty.name;
  const held = order.hold.state === 'held';
  const delivered = order.status === 'delivered';
  const closing = closes && left !== null
    ? <>Closes on its own in <b>{left} {left === 1 ? 'day' : 'days'}</b> ({formatDate(closes)}){held ? ', when the payment goes to the seller' : ''}.</>
    : <>Once it is marked delivered, there are {state.autoReleaseDays} days to say whether it arrived.</>;

  /** "I received it": closes the order for good, and under protection pays the seller. */
  async function received() {
    const sure = await confirmAsk({
      title: held ? 'Release the payment to the seller?' : 'Is it in your hands?',
      body: held
        ? `Only confirm once you have the item and it is what you ordered. This pays ${formatMoney(order.hold.amountMinor, order.currency)} to the seller and cannot be undone - after this you can no longer open a dispute.`
        : 'Only confirm once you have the item and it is what you ordered. This closes the order and cannot be undone.',
      action: held ? 'Yes, release the payment' : 'Yes, I have it',
    });
    if (!sure) return;
    setBusy('confirm');
    setError(null);
    try {
      await api.confirmOrder(order.id);
      haptic('success');
      await onDone();
      onConfirmed?.();
    } catch (err) {
      haptic('error');
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(null);
    }
  }

  async function notYet() {
    const sure = await confirmAsk({
      title: 'Not received yet?',
      body: <>We tell <b>{other}</b> it has not reached you{sinceSent !== null ? <> - {sinceSent} {sinceSent === 1 ? 'day' : 'days'} since dispatch</> : null},
        and the order stays open {NOT_RECEIVED_EXTRA_DAYS} more days. You can say this {NOT_RECEIVED_MAX - said.length} more {NOT_RECEIVED_MAX - said.length === 1 ? 'time' : 'times'};
        after that, raise a dispute if it still has not come.</>,
      action: '📭 Not received yet',
    });
    if (!sure) return;
    setBusy('not');
    setError(null);
    try {
      await api.notReceived(order.id);
      haptic('success');
      await onDone();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(null);
    }
  }

  if (seller) {
    return (
      <div className="card card--pad stack" style={{ marginBottom: 20 }}>
        <b>📦 Waiting for {other} to say it arrived</b>
        <p style={{ margin: 0 }}>{sinceSent !== null ? <>Sent {sinceSent} {sinceSent === 1 ? 'day' : 'days'} ago. </> : null}{closing}</p>
        {lastSaid && (
          <p className="notice notice--warn owed-alert" role="alert" style={{ margin: 0 }}>
            <DueIcon />
            <span>
              <b>{other} has not received it yet</b> - said on {formatDate(lastSaid.at)}, {lastSaid.daysSinceDispatch} {lastSaid.daysSinceDispatch === 1 ? 'day' : 'days'} after dispatch. Check with the courier{order.shipment?.awb ? ` (AWB ${order.shipment.awb})` : ''}.
              {said.length > 1 ? ` Said ${said.length} times.` : ''}
            </span>
          </p>
        )}
        {onDispute && (
          <div className="row"><button type="button" className="btn btn--quiet" onClick={onDispute}>⚖️ Raise a dispute</button></div>
        )}
        {error && <ErrorNotice message={error} />}
      </div>
    );
  }

  return (
    <section className="arrask" id="order-arrival" aria-labelledby="arrask-title">
      <div className="arrask__head">
        <span className="arrask__icon" aria-hidden="true">📦</span>
        <div className="arrask__titles">
          <span className="arrask__eyebrow">{delivered ? 'Marked delivered' : 'On its way'} · your answer needed</span>
          <h2 id="arrask-title" className="arrask__title">Did it arrive?</h2>
        </div>
      </div>
      <p className="arrask__body">Tell us as soon as it is in your hands, or if it has not come. {closing}</p>
      {lastSaid && (
        <p className="notice notice--warn owed-alert" role="status" style={{ margin: 0 }}>
          <DueIcon />
          <span>
            You said it has not arrived on {formatDate(lastSaid.at)}. {other} was told.
            {said.length > 1 ? ` Said ${said.length} times.` : ''}
          </span>
        </p>
      )}
      {canConfirm && (
        <button type="button" className="btn btn--lg btn--block arrask__yes" disabled={busy !== null}
          onClick={() => void received()}>
          {busy === 'confirm' ? 'Confirming…' : held ? '📬 Yes, it arrived — release the payment' : '📬 Yes, I received it'}
        </button>
      )}
      <div className="arrask__alt">
        {actions.includes('not_received') && (
          <button type="button" className="btn btn--ghost arrask__no" disabled={busy !== null} onClick={() => void notYet()}>
            {busy === 'not' ? 'Saving…' : '📭 Not received yet'}
          </button>
        )}
        {onDispute && (
          <button type="button" className="btn btn--ghost arrask__no" disabled={busy !== null} onClick={onDispute}>
            ⚖️ Raise a dispute
          </button>
        )}
      </div>
      {!actions.includes('not_received') && said.length >= NOT_RECEIVED_MAX && (
        <span className="field__hint">Still not there after {said.length} times? Raise a dispute - a community manager will look into it.</span>
      )}
      {canConfirm && (
        <p className="arrask__note">
          ⭐ Confirming counts as a completed order on your record, and opens your review of the shop.
        </p>
      )}
      {error && <ErrorNotice message={error} />}
    </section>
  );
}

/** A shop's first ever paid sale - as the server counts it - marked once on this device. */
function FirstSale({ itemName, storeId }: { itemName: string; storeId: string }) {
  const [show, setShow] = useState(() => firstTime(`sale:${storeId}`));
  if (!show) return null;
  return (
    <SuccessMoment title="Your first sale!" confetti detail={itemName}
      body="Somebody paid for something you listed. Ship it well - your first review starts your reputation."
      primary={{ label: 'Pack it up', onClick: () => {} }} onClose={() => setShow(false)} />
  );
}

/** What a toast says once an order action went through, for the ones without a sheet of their own. */
const DONE_WORDS: Record<string, string> = {
  reject: 'Order turned down. The buyer has been told.',
  close: 'Order closed.',
  cancel: 'Order cancelled.',
  settle: 'Thanks - your answer is with the buyer.',
  dispute: 'Dispute opened. A community manager will look at it.',
  'dispute-reversal': 'Dispute raised.',
  'request-details': 'Asked the buyer for their refund details.',
  'submit-reversal': 'Refund sent. The buyer has been told.',
  'confirm-details': 'Refund details confirmed.',
  ack: 'Thanks for confirming the refund.',
  'ack-no': 'Noted - the seller has been told it has not arrived.',
  'credit-yes': 'Thanks for confirming.',
  'credit-no': 'Noted - the seller has been told.',
};

/**
 * The sheet after the order's big steps: paid, received.
 *
 * Paid through Buyer Protection is a tick - the money is with Figmark. Paid
 * directly is an hourglass: the buyer says it was sent, and nobody has
 * confirmed it yet, so a tick would be the screen claiming more than it knows.
 */
function OrderMomentSheet({ name, order, sellerName, onClose }: {
  name: string;
  order: Order;
  sellerName: string | null;
  onClose: () => void;
}) {
  const [first] = useState(() => (name === 'claim' && order.paymentStatus === 'paid' ? firstTime('purchase') : false));
  const seller = sellerName ?? 'the seller';
  const toTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });
  if (name === 'confirm') {
    return (
      <SuccessMoment title="Enjoy it!" detail={order.itemName}
        body={order.hold.state === 'released'
          ? `Thanks for confirming. The payment is on its way to ${seller}.`
          : 'Thanks for confirming it arrived.'}
        primary={{ label: '⭐ Rate the seller', onClick: () => document.getElementById('order-review')?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }}
        onClose={onClose} />
    );
  }
  if (order.paymentStatus === 'paid') {
    return (
      <SuccessMoment title="Order placed" confetti={first}
        detail={formatMoney(orderMoney(order).paidMinor, order.currency)}
        body={order.protection != null
          ? `${order.itemName} is yours. Figmark holds the payment safely until it reaches you.`
          : `${order.itemName} is yours. ${seller} has been told.`}
        primary={{ label: 'Track my order', onClick: toTop }} onClose={onClose} />
    );
  }
  return (
    <SuccessMoment tone="pending" title="Sent to the seller" detail={order.itemName}
      body={`We've told ${seller} you paid. Once they confirm the money arrived, your order moves ahead.`}
      primary={{ label: 'See my order', onClick: toTop }} onClose={onClose} />
  );
}

/** Delivered to the buyer: the nudge to put it on a collection shelf. */
/**
 * The moment worth showing off on this order, with its picture: a spot booked
 * in a pre-order, a purchase, a delivery - or, for the shop, a sale. Shared
 * from the moment it happens, when it feels best, which is when it travels.
 */
function OrderMoment({ data, state }: { data: OrderTracking; state: OrderState }) {
  const { order, listing } = data;
  // Nothing to celebrate on an order that was called off, whichever way.
  if (order.placedAt === null || !listing || isStopped(order.status)) return null;
  // Nor before the shop has the money: an unchecked "I paid", or one it said never came.
  if (state.side === 'buyer' && (order.paymentStatus === 'claimed' || order.paymentStatus === 'unpaid') && order.status !== 'delivered') return null;
  const pre = listing.preOrder && listing.preOrder.threshold > 0 ? listing.preOrder : null;
  const left = pre ? Math.max(0, pre.threshold - pre.joined) : 0;
  const badge = shopBadge(data.sellerBadge ? {
    storefrontName: data.sellerName, photoUrl: data.sellerBadge.photoUrl,
    level: { level: data.sellerBadge.level, title: data.sellerBadge.title },
  } : null, data.sellerName);
  const base = {
    photo: listing.photoUrl,
    title: order.itemName,
    detail: pre ? 'Pre-order · Buyer Protection' : 'Buyer Protection on Figmark',
    // The item's own price: a discount this buyer had through somebody's link is theirs, not the item's.
    price: formatMoney(order.unitPriceMinor + (order.affiliate?.buyerOffMinor ?? 0), order.currency),
    fill: pre ? { joined: Math.min(pre.joined, pre.threshold), threshold: pre.threshold } : null,
    badge,
    seed: listing.id,
  };

  if (state.side === 'seller') {
    // Not a sale until money has actually arrived: a booking, or a payment the
    // buyer says they sent, is not something to announce yet.
    if (order.paymentStatus === 'unpaid' || order.paymentStatus === 'claimed') return null;
    const filled = Boolean(pre && left === 0);
    const kind = filled ? 'filled' as const : 'sold' as const;
    const spec: ShareSpec = {
      kind,
      moment: {
        ...base,
        price: null,
        detail: filled ? 'Pre-order full - it ships' : 'More drops on the shop',
        headline: filled ? 'Pre-order filled' : 'Another one sold',
      },
      link: { to: 'item', listingId: listing.id, moment: kind, own: true },
      caption: filled
        ? `Pre-order full: ${order.itemName} 🏁 Thank you! Follow the shop for the next drop.`
        : `Just sold: ${order.itemName} 🔥 More drops coming - follow the shop.`,
      target: listing.id,
      storeId: order.sellerId,
    };
    return (
      <>
        {data.firstSale && <FirstSale itemName={order.itemName} storeId={order.sellerId} />}
        <MomentBanner spec={spec} title={filled ? 'It filled! Tell everyone' : 'Sold! Tell your followers'}
          note="A sale is the best advert you have. Post it to your Status - it brings the next buyer, and counts for your Grow quests." />
      </>
    );
  }

  // A friend saves through the buyer's own link, when the shop gives money off for one.
  const off = listing.affiliate && listing.buyerOffMinor ? formatMoney(listing.buyerOffMinor, order.currency) : null;
  const delivered = order.status === 'delivered';
  const kind = delivered ? 'delivered' as const : pre ? 'booked' as const : 'purchased' as const;
  const words = {
    delivered: {
      headline: 'Finally landed',
      caption: `It's here! 📦 ${order.itemName} just arrived - bought on Figmark.`,
      title: 'It arrived. Show it off', note: 'An unboxing picture is the best thing you can post. Friends who open your link count for your quests.',
    },
    booked: {
      headline: 'I\'m in on this pre-order',
      caption: left > 0
        ? `I just booked a spot in this pre-order on Figmark - ${left} spot${left === 1 ? '' : 's'} left. Join me before it fills 👇`
        : `I booked a spot in this pre-order on Figmark 🎟`,
      title: 'You\'re in! Help it fill', note: 'Pre-orders ship when they fill. Every friend who joins gets it moving - and counts for your quests.',
    },
    purchased: {
      headline: 'Just got mine',
      caption: `Just picked up ${order.itemName} on Figmark 🛍`,
      title: 'Secured. Show it off', note: 'Share the picture - friends who open your link, join or buy all count for your quests.',
    },
  }[kind];
  const spec: ShareSpec = {
    kind,
    moment: {
      ...base, headline: words.headline, discount: off,
      deal: off ? formatMoney(Math.max(100, order.unitPriceMinor + (order.affiliate?.buyerOffMinor ?? 0) - (listing.buyerOffMinor ?? 0)), order.currency) : null,
    },
    link: { to: 'item', listingId: listing.id, moment: kind, affiliate: Boolean(listing.affiliate) },
    caption: off ? `${words.caption} 🎁 Get ${off} off with my link:` : words.caption,
    target: listing.id,
  };
  return <MomentBanner spec={spec} title={words.title} note={words.note} />;
}

function CollectionPrompt({ state }: { state: OrderState }) {
  if (state.side !== 'buyer' || state.order.status !== 'delivered') return null;
  const received = state.order.receivedAt;
  return (
    <>
      {received && (
        <p className="notice notice--ok" style={{ marginBottom: 12 }}>
          📬 You confirmed you received this on {formatDate(received)}.
        </p>
      )}
      <CollectionCard state={state} />
    </>
  );
}

function CollectionCard({ state }: { state: OrderState }) {
  return state.inCollection ? (
    <p className="notice notice--ok" style={{ marginBottom: 20 }}>
      🎁 This is in your <Link to="/me?tab=collection#collection">collection</Link>.
    </p>
  ) : (
    <div className="card card--pad row row--between" style={{ marginBottom: 20, flexWrap: 'wrap' }}>
      <span>🎁 <b>It's yours!</b> Put it on your collection shelf for everyone to see.</span>
      <Link to="/me?tab=collection#ready" className="btn btn--sm">Add to collection</Link>
    </div>
  );
}

/**
 * Disputes on this order - the first, recording-only version.
 *
 * When the side that paid is told the money never came, they get a Dispute
 * button right there. Either side can also raise a dispute about anything
 * else, with a reason. Both only put it on record - on the timeline, in
 * My disputes for both people, and in a notification to the other side.
 */
function DisputePanel({ state, raiseAsk = 0 }: {
  state: OrderState;
  /** Counts the header's Dispute presses: each opens the raise popup here. */
  raiseAsk?: number;
}) {
  const [raising, setRaising] = useState<{ subject?: string; label: string } | null>(null);
  const { order } = state;
  // A payment the seller said never came is what the header's Dispute is
  // about, so it opens exactly what "Dispute this" opens: the payment dispute.
  const paymentEntry = state.disputable.find((entry) => entry.kind === 'payment_rejected') ?? null;
  const raiseFor = (entry: DisputeSubject) => setRaising({ subject: entry.subject, label: `${order.itemName} — ${entry.label}` });
  useEffect(() => {
    if (raiseAsk <= 0) return;
    if (paymentEntry) raiseFor(paymentEntry);
    else setRaising({ label: order.itemName });
    // Only a fresh press opens it, not the order reloading under it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raiseAsk]);
  // Every dispute on the order, of any kind, each opening the one page it is
  // worked on.
  const raised = order.disputeLinks ?? [];
  const counterpartyId = state.side === 'buyer' ? order.sellerId : order.buyerId;

  return (
    <div className="stack" style={{ marginBottom: 20 }}>
      {state.disputable.map((entry) => (
        <div key={entry.subject} className="disputebar">
          <span>⚠️ {entry.label}.</span>
          <button type="button" className="btn btn--sm btn--danger"
            onClick={() => raiseFor(entry)}>
            ⚖️ Dispute this
          </button>
        </div>
      ))}

      {raised.map((dispute) => (
        <Link key={dispute.id} to={`/dispute/${dispute.id}`} className="disputebar disputebar--done">
          <span>
            ⚖️ {DISPUTE_TOPIC_LABELS[dispute.topic]} — raised by the {dispute.raisedSide} on{' '}
            {formatDateOrdinal(dispute.raisedAt)}. Open the dispute
          </span>
          <Icon name="right" size={14} />
        </Link>
      ))}

      {/* Anything else about the order: a community manager the raiser picks
          hears it, for the dispute fee. A protected purchase has its own
          claim above, heard by its assigned manager for free. */}
      {/* Not on a checkout: the seller cannot see it yet, so there is nobody
          to raise it with. */}
      {/* Nor before anything was paid or sent: there is nothing at stake yet. */}
      {/* Raising one about anything else is the Dispute button in the item card's row. */}
      {raising && (
        <RaiseDisputeModal onClose={() => setRaising(null)} orderSubject={raising.subject}
          paymentSubject={paymentEntry?.subject}
          side={state.side ?? undefined}
          nothingPaid={orderMoney(order).paidMinor === 0 && order.paymentStatus !== 'claimed'}
          claimWaiting={order.paymentStatus === 'claimed'}
          protectedOrder={Boolean(order.protection && (order.hold.state === 'held' || order.hold.state === 'disputed'))}
          target={{ type: 'order', id: order.id, againstId: counterpartyId, label: raising.label }} />
      )}
    </div>
  );
}

/**
 * How to pay for this, which is two genuinely different transactions.
 *
 * Buying direct means the money leaves the buyer's bank and arrives in the
 * seller's, with this app holding nothing but both sides' account of it. Buying
 * with protection means Figmark holds it instead. They are not a setting on
 * one purchase: they differ in who has the money, who can be argued with, and
 * what happens if the box never turns up. So they are offered as two choices
 * with what each one costs and gives up written on it, rather than a tick box
 * on a single Pay button.
 */
function BuyPanel({ order, preOrder = null, busy, onDealMoved, onPaid }: {
  order: Order;
  preOrder?: OrderPreOrder | null;
  busy: string | null;
  /** The shop edited the private deal this checkout is for. */
  onDealMoved: () => void;
  onPaid: (body: { reference: string; screenshot: string | null; plan?: 'full' | 'advance' }) => void | Promise<void>;
}) {
  const [plan, setPlan] = useState<'full' | 'advance'>('full');
  const [quote, setQuote] = useState<Checkout | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [route, setRoute] = useState<'direct' | 'protected' | null>(null);
  // Bumped when the buyer picks between an offer and a loyalty reward, to price it again.
  const [repriced, setRepriced] = useState(0);
  // The item set aside for this buyer to pay the seller directly, and where to send the money.
  const [held, setHeld] = useState<{ until: string | null; payment: SellerPaymentDetails } | null>(null);
  const [holding, setHolding] = useState(false);
  // Beaten to it: somebody else is paying for it right now.
  const [holdRefusal, setHoldRefusal] = useState<{ message: string; heldUntil: string | null } | null>(null);
  // The buyer stepped back out of paying directly: a hold still running is not
  // reopened under them.
  const [leftDirect, setLeftDirect] = useState(false);
  // Whether there is anywhere to send it: the order's own address, else the
  // buyer's default. Nothing can be bought until there is.
  const [hasAddress, setHasAddress] = useState<boolean | null>(order.shipTo ? true : null);
  useEffect(() => {
    if (order.shipTo) { setHasAddress(true); return; }
    const check = () => void api.addresses()
      .then((book) => setHasAddress(Boolean(defaultAddress(book.addresses))))
      .catch(() => setHasAddress(null));
    check();
    // An address added in another tab counts as soon as the buyer is back.
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, [order.shipTo, order.updatedAt]);

  /** Set the item aside, then show where to pay. Asked again while it is held, the same hold comes back. */
  async function startDirect() {
    setHolding(true);
    setHoldRefusal(null);
    try {
      const answer = await api.holdForPayment(order.id);
      setHeld({ until: answer.until, payment: answer.sellerPayment });
      setRoute('direct');
    } catch (err) {
      const heldUntil = err instanceof ApiRequestError && typeof err.detail?.heldUntil === 'string' ? err.detail.heldUntil : null;
      setHoldRefusal({ message: err instanceof ApiRequestError ? err.message : 'Could not set it aside for you.', heldUntil });
      setRoute(null);
      // Show the checkout as it is now.
      setRepriced((n) => n + 1);
    } finally {
      setHolding(false);
    }
  }

  /** The other buyer's hold may be over: show the checkout as it is now. */
  const recheckHold = useCallback(() => {
    setHoldRefusal(null);
    setRepriced((n) => n + 1);
  }, []);

  useEffect(() => {
    void api
      .checkout(order.id)
      .then(setQuote)
      .catch((err: unknown) =>
        setError(err instanceof ApiRequestError ? err.message : 'Could not price this order.'),
      );
    // Again whenever the price on the order moves, so the totals below are
    // never the ones from before it did.
  }, [order.id, order.unitPriceMinor, order.quantity, repriced]);

  // A reload while the item is set aside comes straight back to where to pay,
  // with the clock still running, rather than to the choice made already.
  useEffect(() => {
    if (quote?.holdUntil && quote.sellerPayment && route === null && !leftDirect) setRoute('direct');
  }, [quote, route, leftDirect]);

  // A private deal can be edited while its buyer is on the way to paying. Watched
  // here, so they never send money on terms that have gone.
  const [dealEdited, setDealEdited] = useState(false);
  const deal = quote?.deal ?? null;
  const dealStamp = deal?.editedAt ?? null;
  useEffect(() => {
    if (!deal) return undefined;
    if (deal.edited) { setDealEdited(true); return undefined; }
    return onDealChanged(order.listingId, async () => {
      if ((await api.dealStamp(order.listingId)).editedAt !== dealStamp) setDealEdited(true);
    });
  }, [Boolean(deal), deal?.edited, dealStamp, order.listingId]); // eslint-disable-line react-hooks/exhaustive-deps -- the deal is these three facts
  useEffect(() => {
    if (dealEdited) onDealMoved();
  }, [dealEdited]); // eslint-disable-line react-hooks/exhaustive-deps -- said once

  if (error) return <ErrorNotice message={error} />;
  if (!quote) return <SkelBlock h={86} r={14} />;

  if (dealEdited) {
    return (
      <div className="notice notice--warn stack" role="alert">
        <span>
          <b>✏️ The shop edited this deal.</b> Its timer has started again, and this checkout is closed. Look at the new deal and start from there.
        </span>
        <span className="row" style={{ flexWrap: 'wrap' }}>
          <Link className="btn" to={`/listing/${order.listingId}`} replace>See the new deal</Link>
          {quote.seller.handle && (
            <Link className="btn btn--ghost" to={`/messages/${encodeURIComponent(quote.seller.handle)}`}>Message the shop</Link>
          )}
        </span>
        <small>Already sent the money? Don&apos;t pay again. Message the shop first.</small>
      </div>
    );
  }

  if (quote.unavailable && quote.heldUntil) {
    return (
      <HeldNotice listingId={order.listingId} until={quote.heldUntil} message={quote.unavailable} onRecheck={recheckHold} />
    );
  }

  if (quote.unavailable) {
    return (
      <div className="stack">
        <p className="cartnote cartnote--gone"><Svg name="box" size={14} /> {quote.unavailable}</p>
        <span className="row" style={{ flexWrap: 'wrap' }}>
          <Link className="btn btn--ghost" to={`/listing/${order.listingId}`}>Back to the item</Link>
          <button type="button" className="btn btn--quiet" onClick={() => void api.discardCheckout(order.id).then(() => window.dispatchEvent(new Event('figmark:cart'))).finally(() => window.history.back())}>
            Remove from cart
          </button>
        </span>
      </div>
    );
  }

  const protectionFee = quote.protectionFeeMinor;
  const canProtect = quote.protectionAvailable;
  const canPayDirect = (quote.directReady ?? quote.sellerPayment !== null) && !quote.directPaused;
  const noAddress = hasAddress === false;

  /* Credit the seller kept for this buyer counts towards what is due now -
     an advance first, then the balance - so the price on every way to buy
     is what actually leaves their account. */
  const credit = quote.creditMinor ?? 0;
  // Paying everything rather than an advance earns the shop's pay-in-full offer, when it has one.
  const prepaySaving = quote.prepaySavingMinor ?? 0;
  const fullDue = Math.max(0, quote.itemMinor - (plan === 'advance' ? 0 : prepaySaving));
  const planDue = plan === 'advance' && quote.advanceMinor != null ? quote.advanceMinor : fullDue;
  const dueNow = Math.max(0, planDue - credit);
  const coveredByCredit = credit > 0 && dueNow === 0;

  // Where to pay: from setting it aside just now, or a hold still running from before a reload.
  const directPayment = held?.payment ?? (quote.holdUntil ? quote.sellerPayment : null);
  if (route === 'direct' && directPayment) {
    return (
      <DirectPay
        orderId={order.id}
        quote={{ ...quote, itemMinor: dueNow }}
        payment={directPayment}
        until={held ? held.until : quote.holdUntil ?? null}
        busy={busy === 'claim'}
        onPaid={(body) => onPaid({ ...body, plan })}
        onBack={() => { setLeftDirect(true); setRoute(null); }}
        onRefresh={() => {
          // Back to the ways to buy, on the checkout as it is now.
          setLeftDirect(true);
          setHeld(null);
          setRoute(null);
          recheckHold();
        }}
      />
    );
  }

  return (
    <div className="stack">
      {quote.acceptedPayBy && (
        <PayCard dueAt={quote.acceptedPayBy} fromAt={quote.acceptedPayFrom} badge="Held for you off the waitlist"
          title={<>Pay for exactly {order.quantity === 1 ? '1 spot' : `${order.quantity} spots`} before the clock runs out</>}>
          <p>Or {order.quantity === 1 ? 'it goes' : 'they go'} to the next buyer on the waitlist.</p>
        </PayCard>
      )}
      {preOrder && order.placedAt === null && <PreOrderSummary pre={preOrder} />}
      {quote.priceChange && <PriceChangeNote change={quote.priceChange} currency={quote.currency} />}
      <CheckoutDeals order={order} quote={quote} payingFull={plan !== 'advance'} onRepriced={() => setRepriced((n) => n + 1)}
        fill={preOrder && preOrder.stage === 'filling' ? { joined: preOrder.joined, threshold: preOrder.threshold } : null} />
      {credit > 0 && (
        <>
          <dl className="kv kv--credit">
            <dt>💰 Credit kept for you by <PersonLink party={quote.seller} bare /></dt>
            <dd>−{formatMoney(Math.min(credit, planDue), quote.currency)}</dd>
          </dl>
          <dl className="kv"><dt><strong>Due now</strong></dt><dd><strong>{formatMoney(dueNow, quote.currency)}</strong></dd></dl>
        </>
      )}
      {coveredByCredit && (
        <div className="card card--pad stack">
          <p style={{ margin: 0 }}>
            Your credit covers {plan === 'advance' ? 'the advance' : 'the whole item'} — nothing to send.
          </p>
          <button type="button" className="btn btn--block" disabled={busy === 'claim' || noAddress}
            onClick={() => void onPaid({ reference: '', screenshot: null, plan })}>
            {busy === 'claim' ? 'Placing…' : '💰 Place order with my credit'}
          </button>
        </div>
      )}

      {/* Full or advance, offered only where the seller takes an advance. The
          method chosen below is then the one every later payment uses. */}
      {quote.advanceMinor != null && (
        <div className="seg seg--vivid" role="radiogroup" aria-label="How much to pay now">
          <button type="button" role="radio" aria-checked={plan === 'full'}
            className={plan === 'full' ? 'is-on' : ''} onClick={() => setPlan('full')}>
            💯 Pay full · {formatMoney(Math.max(0, quote.itemMinor - prepaySaving - credit), quote.currency)}
            {prepaySaving > 0 && ` (save ${formatMoney(prepaySaving, quote.currency)})`}
          </button>
          <button type="button" role="radio" aria-checked={plan === 'advance'}
            className={plan === 'advance' ? 'is-on' : ''} onClick={() => setPlan('advance')}>
            🌱 Pay advance · {formatMoney(Math.max(0, quote.advanceMinor - credit), quote.currency)}
          </button>
        </div>
      )}
      {plan === 'advance' && quote.advanceMinor != null && (
        <p className="block block--play buyway__adv">
          <b>Booking amount:</b> {quote.advanceFlatMinor ? formatMoney(quote.advanceMinor, quote.currency) : `${quote.advancePercent}%`} now, {formatMoney(quote.itemMinor - quote.advanceMinor, quote.currency)} later
          from My Purchases{quote.shippingLater && (quote.shippingMinor ?? 0) > 0 ? ', plus the shipping' : ''} — using the same payment method you pick here.
        </p>
      )}

      {holdRefusal && (holdRefusal.heldUntil
        ? <HeldNotice listingId={order.listingId} until={holdRefusal.heldUntil} message={holdRefusal.message} onRecheck={recheckHold} />
        : <ErrorNotice message={holdRefusal.message} />)}

      <div className="buyway__headrow">
        <span className="buyway__head">Choose how to buy</span>
        <CreditChip storeId={order.sellerId} inline />
      </div>
      <p className="muted" style={{ margin: 0, fontSize: '0.85rem' }}>
        ⓘ Once you place this order, <b>only the seller can cancel it</b> — you can't cancel it yourself.
        Ask them first if you're unsure. If they don't act, you can raise a dispute later.
      </p>
      {noAddress && (
        <p className="notice notice--warn" style={{ margin: 0 }}>
          <Svg name="home" size={14} /> Add a delivery address under <b>Ship to</b> first, so the seller knows where to send it.
          Then choose how to buy.
        </p>
      )}
      <button type="button" className="buyway buyway--sea" disabled={!canPayDirect || coveredByCredit || noAddress} style={{ ['--i' as string]: 0 }}
        aria-busy={holding} onClick={() => void startDirect()}>
        <span className="buyway__icon"><Svg name="coin" size={20} /></span>
        <span className="buyway__text">
          <span className="buyway__title">Buy directly</span>
          <span className="buyway__note">
            {quote.directPaused ? 'Paused for this shop'
              : holding ? 'Setting it aside for you…'
              : canPayDirect ? 'Pay the seller yourself · no protection'
              : 'The seller has no payment details yet'}
          </span>
        </span>
        <span className="buyway__price">{formatMoney(dueNow, quote.currency)}</span>
        <span className="buyway__go" aria-hidden="true"><Icon name="right" size={16} /></span>
      </button>

      <button type="button" className={`buyway buyway--cool${route === 'protected' ? ' is-on' : ''}`}
        disabled={!canProtect || coveredByCredit || noAddress} style={{ ['--i' as string]: 1 }}
        onClick={() => setRoute('protected')}>
        <span className="buyway__icon"><Svg name="shield" size={20} /></span>
        <span className="buyway__text">
          <span className="buyway__title">Buy with Buyer Protection</span>
          <span className="buyway__note">
            {canProtect ? `Figmark holds it until it arrives · ${formatMoney(protectionFee, quote.currency)} fee` : 'Not available right now'}
          </span>
        </span>
        <span className="buyway__price">{formatMoney(dueNow + protectionFee, quote.currency)}</span>
        <span className="buyway__go" aria-hidden="true"><Icon name="right" size={16} /></span>
      </button>

      {route === 'protected' && (
        <div className="card card--pad stack">
          <dl className="kv">
            <dt>Buyer protection · held by Figmark, with a community manager assigned</dt>
            <dd>{formatMoney(protectionFee, quote.currency)}</dd>
          </dl>
          <dl className="kv">
            <dt><strong>Total</strong></dt>
            <dd><strong>{formatMoney(dueNow + protectionFee, quote.currency)}</strong></dd>
          </dl>

          {/* Said before the button rather than after it is pressed: the fee
              is priced, and the part that moves the money is not built.
              Offering a live Pay here would be the screen lying. */}
          <p className="notice notice--warn" style={{ marginBottom: 0 }}>
            <strong>Work in progress.</strong> Pricing Buyer Protection works; paying into it does not
            yet. Buy directly from the seller in the meantime.
          </p>
          <button className="btn btn--lg" disabled>
            Pay {formatMoney(dueNow + protectionFee, quote.currency)}
          </button>
        </div>
      )}

    </div>
  );
}

/**
 * Paying the seller yourself, and proving you did.
 *
 * The details are theirs, copied as they typed them — this app is not moving
 * the money and must not imply it checked the account exists. What it can do is
 * make the buyer's proof part of the order, because the screenshot is the whole
 * of their case if the seller later says nothing arrived.
 */
function DirectPay({ orderId, quote, payment, until, busy, onPaid, onBack, onRefresh }: {
  /** Quoted in the payment note, so the seller can match the money to the order. */
  orderId: string;
  quote: Checkout;
  payment: SellerPaymentDetails;
  /** When the item set aside for this buyer stops being theirs; null when nothing needs holding. */
  until: string | null;
  busy: boolean;
  onPaid: (body: { reference: string; screenshot: string | null }) => void | Promise<void>;
  onBack: () => void;
  /** Time ran out: read the checkout again, to buy it again. */
  onRefresh: () => void;
}) {
  const [reference, setReference] = useState('');
  const [screenshot, setScreenshot] = useState<string | null>(null);
  const [shrinking, setShrinking] = useState(false);
  const [paid, setPaid] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setShrinking(true);
    setError(null);
    try {
      setScreenshot(await downscale(file));
    } catch {
      setError('That image could not be read. A PNG or JPEG screenshot works.');
    } finally {
      setShrinking(false);
    }
  }

  const rows: [string, string | null | undefined][] = [
    ['UPI', payment.upiId],
    ['Account name', payment.accountName],
    ['Account number', payment.accountNumber],
    ['IFSC', payment.ifsc],
  ];

  // What this buyer was told to send. If the total moves while they are away
  // paying, a second press must not tell the seller they sent the new one.
  const [askedMinor] = useState(quote.itemMinor);
  const moved = quote.itemMinor !== askedMinor;

  const left = useSecondsLeft(until);
  // Somebody else may have it now, so where to send the money is no longer shown.
  const over = Boolean(until) && left === 0;

  if (moved) {
    return (
      <div className="notice notice--warn stack" role="alert">
        <span>
          <b>The total changed from {formatMoney(askedMinor, quote.currency)} to {formatMoney(quote.itemMinor, quote.currency)}.</b>{' '}
          Nothing has been told to the seller.
        </span>
        <span>If you already sent {formatMoney(askedMinor, quote.currency)}, don&apos;t pay again. Message the shop first.</span>
        <span className="row" style={{ flexWrap: 'wrap' }}>
          {quote.seller.handle && (
            <Link className="btn btn--ghost" to={`/messages/${encodeURIComponent(quote.seller.handle)}`}>Message the shop</Link>
          )}
          <button type="button" className="btn" onClick={onRefresh}>I have not paid - see the new total</button>
        </span>
      </div>
    );
  }

  return (
    <div className="stack">
      <BackBar onBack={onBack}>Pay another way</BackBar>

      {until && (left > 0 ? (
        <p className="notice notice--ok" role="timer" aria-live="off">
          ⏳ Set aside for you for <b>{clock(left)}</b>. Nobody else can buy it while you pay.
        </p>
      ) : (
        <div className="notice notice--warn stack">
          <span>
            <b>Your {HOLD_MINUTES} minutes are up</b> and it is back on sale. If you have already sent the money,
            tell the seller below straight away.
          </span>
          <span className="row" style={{ flexWrap: 'nowrap' }}>
            <span>If not, refresh and buy again.</span>
            <button type="button" className="iconbtn" aria-label="Refresh and buy again" title="Refresh and buy again" onClick={onRefresh}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7" />
              </svg>
            </button>
          </span>
          <span>
            This counts as an item left unpaid, and you get a warning for it. Buying the same item, or telling the seller
            below that you have sent the payment, removes the warning.
          </span>
        </div>
      ))}

      {!over && <div className="card card--pad stack">
        <div className="row row--between">
          <strong>Send {formatMoney(quote.itemMinor, quote.currency)} to <PersonLink party={quote.seller} bare /></strong>
        </div>
        {rows.filter(([, value]) => value).map(([label, value]) => (
          <dl className="kv" key={label}>
            <dt>{label}</dt>
            <dd><code>{value}</code></dd>
          </dl>
        ))}
        <dl className="kv">
          <dt>Order number <span className="faint">· put it in the payment note</span></dt>
          <dd><code>{orderId}</code></dd>
        </dl>
        {payment.qrUrl && (
          <figure className="payqr">
            <img loading="lazy" decoding="async" src={payment.qrUrl} alt={`QR code to pay ${quote.seller.name ?? 'the seller'}`} className="payqr__img" />
            <figcaption className="faint">Scan with any UPI app</figcaption>
          </figure>
        )}
        {payment.instructions && <p className="faint" style={{ margin: 0 }}>{payment.instructions}</p>}
      </div>}

      <p className="notice notice--info">
        Figmark is not handling this payment and is not holding anything. Once you have sent it,
        tell <PersonLink party={quote.seller} bare /> here — they confirm it landed before the order moves.
      </p>

      <label className="tick tick--wide">
        <input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} />
        <span>I have sent the payment</span>
      </label>

      {paid && (
        <>
          <label className="field">
            <span>Transaction reference (optional)</span>
            <input value={reference} onChange={(e) => setReference(e.target.value)}
              placeholder="The UTR or reference your app gave you" />
          </label>

          <label className="field">
            <span>Screenshot of the payment (required)</span>
            <input type="file" accept="image/*" required onChange={(e) => void pick(e.target.files?.[0])} />
            <span className="field__hint">
              {shrinking ? 'Compressing it…' : 'Compressed on this device before it is sent. The seller checks it before confirming.'}
            </span>
          </label>

          {screenshot && (
            <img loading="lazy" decoding="async" src={screenshot} alt="Your payment confirmation" className="proof" />
          )}

          {error && <ErrorNotice message={error} />}

          {/* A slide, not a tap: this tells somebody money is on its way to them,
              and should never happen from a stray touch. */}
          <SlideToConfirm on={false} label="Slide to tell the seller I paid" onLabel="Telling the seller"
            disabled={busy || shrinking || !screenshot} working={busy}
            onChange={(next) => { if (next) void onPaid({ reference: reference.trim(), screenshot }); }} />
          {!screenshot && (
            <span className="field__hint" style={{ marginTop: -6 }}>Add the screenshot of the payment first.</span>
          )}
        </>
      )}
    </div>
  );
}

/** Seconds until `until`, ticking down once a second; 0 once it has passed or when there is none. */
function useSecondsLeft(until: string | null): number {
  const count = () => (until ? Math.max(0, Math.ceil((Date.parse(until) - Date.now()) / 1000)) : 0);
  const [left, setLeft] = useState(count);
  useEffect(() => {
    setLeft(count());
    if (!until) return;
    const timer = window.setInterval(() => setLeft(count()), 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [until]);
  return left;
}

/** 7:05 */
function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/**
 * Somebody else is paying the seller for this right now. Said before this
 * buyer sends anything, with a way to be told if it comes back.
 */
function HeldNotice({ listingId, until, message, onRecheck }: {
  listingId: string;
  until: string;
  message: string;
  /** Read the checkout again: the item may be free now. */
  onRecheck: () => void;
}) {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Out of date once the hold ends, and perhaps after time away from the page.
  useEffect(() => {
    const timer = window.setTimeout(onRecheck, Math.max(1000, Date.parse(until) - Date.now() + 1000));
    window.addEventListener('focus', onRecheck);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', onRecheck);
    };
  }, [until, onRecheck]);

  async function ask() {
    setBusy(true);
    setError(null);
    try {
      setOn((await api.restockAlert(listingId, !on)).on);
    } catch (err) {
      // Free already: show the ways to buy it rather than an error.
      if (err instanceof ApiRequestError && err.code === 'in_stock') onRecheck();
      else setError(err instanceof ApiRequestError ? err.message : 'Could not set that.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="notice notice--warn stack">
      <span>
        <b>🛒 {message.split('.')[0]}.</b>{' '}
        If they don't finish paying, it comes back on sale at {new Date(until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.
        Nothing has been charged to you.
      </span>
      <button type="button" className={`btn ${on ? 'btn--quiet' : 'btn--ghost'}`} style={{ justifySelf: 'start' }}
        aria-pressed={on} disabled={busy} onClick={() => void ask()}>
        🔔 {on ? 'We will tell you if it comes back' : 'Notify me if it becomes available'}
      </button>
      {on && <small className="faint">We tell you if this buyer does not finish, or when the seller puts it on sale again.</small>}
      {error && <small className="notice notice--error">{error}</small>}
    </div>
  );
}

/**
 * Shrink a screenshot to something an order can carry.
 *
 * Phone screenshots are two or three megabytes and a Cosmos item stops at two,
 * so this is not a nicety. It goes through the same 70-90 KB compression as
 * every other photo: a legible payment confirmation fits well inside that.
 */
const downscale = (file: File): Promise<string> => compressImage(file);

/**
 * Answering a claimed payment.
 *
 * The seller is being asked about a fact only their own bank holds, so the
 * screen shows the buyer's evidence and then gets out of the way. Denying needs
 * a reason because the buyer has already sent money somewhere and "no" on its
 * own tells them nothing about what to do next.
 */
function SettleClaim({ order, busy, onAnswer, onCancel }: {
  order: Order;
  busy: boolean;
  onAnswer: (body: { accept: boolean; reason?: string; keepWaiting?: boolean }) => void | Promise<void>;
  onCancel: () => void;
}) {
  const [denying, setDenying] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [reason, setReason] = useState('');
  // Nothing was ever paid on it: an unchecked "I paid" is all that holds the
  // item, so the seller decides whether the buyer gets another try.
  const firstMoney = order.status === 'pending_payment' && !order.accepted && onlyCreditPaid(order);
  const deniedBefore = (order.pastClaims ?? []).filter((past) => past.decision === 'denied').length;
  const [outcome, setOutcome] = useState<DenyOutcome>(defaultDenyOutcome(deniedBefore));
  const claim = order.paymentClaim;
  // What this claim is actually for - not the order's full price, which is
  // what an advance or a further instalment is never asking to be confirmed
  // against. Absent only on a claim recorded before this field existed.
  const claimedMinor = claim?.amountMinor ?? orderTotalMinor(order);
  const money = orderMoney(order);
  const balanceAfter = Math.max(0, money.outstandingMinor - claimedMinor);
  const claimLabel = claim?.plan === 'additional' ? 'Additional payment'
    : claim?.plan === 'advance' ? 'Advance payment'
    : (order.payments ?? []).some((payment) => payment.kind === 'credit') ? 'The rest, after credit' : 'Full payment';
  // What actually left the buyer's account: one payment can cover other items
  // of theirs, or be more than was owed. The seller checks their bank for this.
  const excessMinor = claim?.excessMinor ?? 0;
  const sentMinor = Math.max(claim?.batchTotalMinor ?? 0, claimedMinor + excessMinor);
  // Credit the seller kept from an earlier overpayment, spent on this order:
  // why a "full payment" can be less than the price.
  const creditMinor = (order.payments ?? []).filter((payment) => payment.kind === 'credit')
    .reduce((sum, payment) => sum + payment.amountMinor, 0);

  return (
    <div className="stack">
      <div className="card card--pad stack claimcard">
        <div className="claimcard__hero">
          <span className="claimcard__label">{claimLabel}</span>
          <span className="claimcard__amount">{formatMoney(sentMinor, order.currency)}</span>
        </div>
        {sentMinor !== claimedMinor && (
          <dl className="kv"><dt>Towards this order</dt><dd>{formatMoney(claimedMinor, order.currency)}</dd></dl>
        )}
        {excessMinor > 0 && (
          <dl className="kv"><dt>Over what was owed (credit for the buyer)</dt><dd>{formatMoney(excessMinor, order.currency)}</dd></dl>
        )}
        {sentMinor - claimedMinor - excessMinor > 0 && (
          <dl className="kv"><dt>For their other items, in the same payment</dt><dd>{formatMoney(sentMinor - claimedMinor - excessMinor, order.currency)}</dd></dl>
        )}
        {creditMinor > 0 && (
          <dl className="kv"><dt>Paid from credit you kept for them</dt><dd>{formatMoney(creditMinor, order.currency)}</dd></dl>
        )}
        <dl className="kv"><dt>Already paid before this{creditMinor > 0 ? ', credit included' : ''}</dt><dd>{formatMoney(money.paidMinor, order.currency)}</dd></dl>
        <dl className="kv"><dt>Order total</dt><dd>{formatMoney(money.totalMinor, order.currency)}</dd></dl>
        <dl className="kv"><dt>Balance left if accepted</dt><dd>{formatMoney(balanceAfter, order.currency)}</dd></dl>
        {claim?.reference && (
          <dl className="kv"><dt>Reference</dt><dd><code>{claim.reference}</code></dd></dl>
        )}
        {claim?.claimedAt && (
          <dl className="kv"><dt>Said to be paid</dt><dd>{timeAgo(claim.claimedAt)}</dd></dl>
        )}
        {claim?.screenshot ? (
          <button type="button" className="claimcard__proof" onClick={() => setViewing(true)} aria-label="View the buyer's screenshot in full">
            <img decoding="async" src={claim.screenshot} alt="The buyer's payment confirmation" />
          </button>
        ) : (
          <p className="faint" style={{ margin: 0 }}>No screenshot — they gave a reference only.</p>
        )}
      </div>
      {viewing && claim?.screenshot && <Lightbox photos={[claim.screenshot]} start={0} plain onClose={() => setViewing(false)} />}

      <p className="faint" style={{ margin: 0 }}>
        Check your own account before answering. Accepting is you saying this {formatMoney(sentMinor, order.currency)} is there.
      </p>

      {denying ? (
        <>
          <label className="field">
            <span>What is wrong</span>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2}
              placeholder="Nothing has arrived, the amount is short, the reference does not match…" />
            <span className="field__hint">The buyer reads this and acts on it.</span>
          </label>
          {firstMoney && <DenyChoice name={`deny-${order.id}`} deniedBefore={deniedBefore} value={outcome} onChange={setOutcome} />}
          <div className="row">
            <button className="btn btn--lg" disabled={busy || reason.trim().length < 4}
              onClick={() => void onAnswer({ accept: false, reason: reason.trim(), ...(firstMoney ? { keepWaiting: outcome === 'chance' && !lastDenyChance(deniedBefore) } : {}) })}>
              {busy ? 'Sending…' : 'It has not arrived'}
            </button>
            <button type="button" className="btn btn--quiet" onClick={() => setDenying(false)}>Back</button>
          </div>
        </>
      ) : (
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className="btn btn--lg" disabled={busy}
            onClick={() => void onAnswer({ accept: true })}>
            {busy ? 'Confirming…' : 'Yes, it arrived'}
          </button>
          <button type="button" className="btn btn--quiet" onClick={() => setDenying(true)}>
            No, it has not
          </button>
          <button type="button" className="btn btn--quiet" onClick={onCancel}>Cancel</button>
        </div>
      )}
    </div>
  );
}

/**
 * Turning an order down before it is accepted - the same dialog the orders
 * list offers, reachable from the order's own page too, so nothing here is a
 * row-only action.
 */
function RejectOrder({ order, busy, onReject, onClose }: {
  order: Order;
  busy: boolean;
  onReject: (reason: string) => void | Promise<void>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');

  return (
    <Modal title="Turn this order down" onClose={onClose}>
      <div className="form">
        <p className="muted">
          {order.itemName} — {formatMoney(orderTotalMinor(order), order.currency)}.
        </p>
        <label className="field">
          <span>Why</span>
          <textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3}
            placeholder="Sold the last one this morning — sorry. Happy to put you first on the next run." />
          <span className="field__hint">
            They see this word for word. If they have already sent money, say what happens to it.
          </span>
        </label>
        <p className="notice notice--warn" style={{ margin: 0 }}>
          The stock goes back on sale and, if they paid, the payment is marked for refund. This
          cannot be undone — a new order would have to be placed.
        </p>
        <button type="button" className="btn btn--danger btn--block" disabled={busy || reason.trim().length < 4}
          onClick={() => void onReject(reason.trim())}>
          {busy ? 'Sending…' : 'Turn it down'}
        </button>
      </div>
    </Modal>
  );
}

/**
 * Closing a delivered order that was never paid in full.
 *
 * It stays open while money is owed, so the balance is never quietly
 * forgotten; the seller who has stopped waiting for it closes it here, and
 * the buyer reads the reason.
 */
function CloseOrder({ order, busy, onCloseOrder, onClose }: {
  order: Order;
  busy: boolean;
  onCloseOrder: (reason: string) => void | Promise<void>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const owed = orderMoney(order).outstandingMinor;

  return (
    <Modal title="Close this order unpaid" onClose={onClose}>
      <div className="form">
        <p className="muted">
          {order.itemName} — <b>{formatMoney(owed, order.currency)}</b> is still unpaid.
        </p>
        <label className="field">
          <span>Why</span>
          <textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3}
            placeholder="Settled in cash at pickup." />
          <span className="field__hint">The buyer sees this word for word.</span>
        </label>
        <p className="notice notice--warn" style={{ margin: 0 }}>
          The order is marked closed with the amount still owed, and reviews open. Nothing is charged
          or refunded. This cannot be undone.
        </p>
        <button type="button" className="btn btn--danger btn--block" disabled={busy || reason.trim().length < 4}
          onClick={() => void onCloseOrder(reason.trim())}>
          {busy ? 'Closing…' : 'Close the order'}
        </button>
      </div>
    </Modal>
  );
}

/**
 * Calling off an order already accepted or placed.
 *
 * Distinct from the pre-acceptance Reject dialog on the orders list: the
 * buyer was already told yes, so the reason and the message to them matter
 * more, not less. If anything was paid, cancelling here starts the reversal
 * instead of finishing straight away — the money needs somewhere to go
 * first.
 */
function CancelOrder({ order, preOrder = false, impact, busy, onCancel, onClose }: {
  order: Order;
  /** A pre-order spot is not stock: it simply goes back to the pre-order. */
  preOrder?: boolean;
  /** What the buyer's other items lose if this one goes. */
  impact: { extraMinor: number; lost: string[] } | null;
  busy: string | null;
  onCancel: (body: { reason: string; message?: string; restock?: boolean; spot?: SpotChoice }) => void | Promise<void>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [restock, setRestock] = useState<boolean | null>(null);
  // A pre-order booking frees spots: the seller says where they go.
  const [spot, setSpot] = useState<SpotChoice | 'leave' | null>(null);
  const [freed, setFreed] = useState<FreedSpots | null>(null);
  const spotPending = preOrder && (freed === null || (freed.spots > 0 && spot === null));
  const paid = orderMoney(order).paidMinor > 0;
  const askStock = order.status !== 'shipped' && !preOrder;

  return (
    <div className="stack">
      <label className="field">
        <span>Why is this being cancelled</span>
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2}
          placeholder="Out of stock, buyer requested it, could not fulfil…" />
      </label>
      <label className="field">
        <span>Message to the buyer</span>
        <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={2}
          placeholder={`Your order for ${order.itemName} has been cancelled${reason ? `: ${reason}` : '.'}`} />
        <span className="field__hint">Sent to them as a message. Edit it, or leave it blank for the default.</span>
      </label>
      {askStock && (
        <RestockChoice quantity={order.quantity} value={restock} onChange={setRestock} />
      )}
      {preOrder && <FreedSpotChoice orderId={order.id} value={spot} onChange={setSpot} onLoaded={setFreed} />}
      {impact && impact.extraMinor > 0 && (
        <p className="notice notice--warn" style={{ margin: 0 }}>
          <strong>This changes the buyer's other prices.</strong> Cancelling ends {impact.lost.join(', ') || 'an offer'} on
          the rest of their order, so they will pay {formatMoney(impact.extraMinor, order.currency)} more. They are told
          straight away, and it is part of the offer terms they accepted.
        </p>
      )}
      {paid && (
        <p className="notice notice--warn" style={{ margin: 0 }}>
          Money has already been paid on this order. Cancelling starts a payment reversal — the order
          moves to <strong>Payment Reversal Pending</strong> until it is recorded.
        </p>
      )}
      <div className="row">
        <button type="button" className="btn btn--danger"
          disabled={busy !== null || reason.trim().length < 4 || (askStock && restock === null) || spotPending}
          onClick={() => void onCancel({ reason: reason.trim(), message: message.trim() || undefined, restock: restock === true, spot: spotFor(spot) })}>
          {busy === 'cancel' ? 'Cancelling…' : 'Cancel order'}
        </button>
        <button type="button" className="btn btn--quiet" onClick={onClose}>Back</button>
      </div>
    </div>
  );
}

/**
 * The reversal of a paid, cancelled order - one step at a time.
 *
 * Refuses to let the seller submit proof until the buyer has somewhere for
 * the money to go, and offers the nudge-the-buyer message instead.
 */
function ReversalPanel({ order, buyerHasReversalDetails, buyerDetails, busy, onRequestDetails, onSubmit, onClose }: {
  order: Order;
  buyerHasReversalDetails: boolean | null;
  buyerDetails: BuyerReversalDetails | null;
  busy: string | null;
  onRequestDetails: (message?: string) => void | Promise<void>;
  onSubmit: (body: { reference?: string; screenshot?: string }) => void | Promise<void>;
  onClose: () => void;
}) {
  const [reference, setReference] = useState('');
  const [screenshot, setScreenshot] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const reversal = order.reversal;

  if (buyerHasReversalDetails === false) {
    return (
      <div className="stack">
        <p className="notice notice--warn" style={{ margin: 0 }}>
          The buyer has not added their Payment Reversal Details yet, so there is nowhere to send
          {' '}{formatMoney(reversal?.amountMinor ?? 0, order.currency)} back to.
        </p>
        <label className="field">
          <span>Message to the buyer</span>
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3}
            placeholder={`Your order for ${order.itemName} is being cancelled and your payment will be reversed. `
              + 'Please update your Payment Reversal Details so we can send it back.'} />
        </label>
        <div className="row">
          <button type="button" className="btn" disabled={busy !== null}
            onClick={() => void onRequestDetails(message.trim() || undefined)}>
            {busy === 'request-details' ? 'Sending…' : 'Send reminder'}
          </button>
          <button type="button" className="btn btn--quiet" onClick={onClose}>Close</button>
        </div>
      </div>
    );
  }

  return (
    <div className="stack">
      <dl className="kv"><dt>Reversal amount</dt><dd>{formatMoney(reversal?.amountMinor ?? 0, order.currency)}</dd></dl>
      {buyerDetails && (
        <div className="card card--pad stack">
          <strong>Send it to</strong>
          <dl className="kv"><dt>Method</dt><dd>{buyerDetails.method}</dd></dl>
          <dl className="kv"><dt>Account / UPI</dt><dd><code>{buyerDetails.identifier}</code></dd></dl>
          <dl className="kv"><dt>Name</dt><dd>{buyerDetails.accountName}</dd></dl>
          {buyerDetails.notes && <p className="faint" style={{ margin: 0 }}>{buyerDetails.notes}</p>}
          {buyerDetails.qrCodeUrl && (
            <img loading="lazy" decoding="async" src={buyerDetails.qrCodeUrl} alt="The buyer's payment QR code" className="payqr__img" />
          )}
        </div>
      )}
      <label className="field">
        <span>Transaction reference (optional)</span>
        <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UTR / reference" />
      </label>
      <label className="field">
        <span>Screenshot of the reversal (required)</span>
        <input type="file" accept="image/*"
          onChange={(e) => { const file = e.target.files?.[0]; if (file) void downscale(file).then(setScreenshot); }} />
      </label>
      {screenshot && <img loading="lazy" decoding="async" src={screenshot} alt="Reversal proof" className="proof" />}
      <div className="row">
        <button type="button" className="btn" disabled={busy !== null || !screenshot}
          onClick={() => void onSubmit({ reference: reference.trim() || undefined, screenshot: screenshot ?? undefined })}>
          {busy === 'submit-reversal' ? 'Recording…' : 'Payment Reversed'}
        </button>
        <button type="button" className="btn btn--quiet" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

/**
 * Opening a dispute: a reason from a list, what happened, and what shows it.
 *
 * The list is per side — a seller cannot claim a parcel never arrived — and it
 * is what makes the queue triageable later. The photographs are most of the
 * argument in a dispute about a physical object, so they are asked for here
 * rather than chased afterwards.
 */
function DisputeForm({ side, busy, onOpen, onCancel }: {
  side: OrderSide;
  busy: boolean;
  onOpen: (body: { reasonCode: string; reason: string; evidence: EvidenceDraft[] }) => void | Promise<void>;
  onCancel: () => void;
}) {
  const reasons = reasonsFor(side);
  const [reasonCode, setReasonCode] = useState<string>(reasons[0]!);
  const [reason, setReason] = useState('');
  const [evidence, setEvidence] = useState<EvidenceDraft[]>([]);

  return (
    <form
      className="form"
      onSubmit={(event) => {
        event.preventDefault();
        void onOpen({ reasonCode, reason: reason.trim(), evidence: evidence.filter((e) => e.url.trim()) });
      }}
    >
      <label className="field">
        <span>What went wrong?</span>
        <Select value={reasonCode} onChange={(e) => setReasonCode(e.target.value)}>
          {reasons.map((code) => (
            <option key={code} value={code}>{DISPUTE_REASON_LABELS[code]}</option>
          ))}
        </Select>
      </label>
      <label className="field">
        <span>In your own words</span>
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3}
          placeholder="What happened, and what you would like done about it." autoFocus={HAS_KEYBOARD} />
        <span className="field__hint">
          The other side reads everything here, and so does whoever settles it if they cannot.
        </span>
      </label>

      <EvidenceFields evidence={evidence} onChange={setEvidence} />

      <div className="row">
        <button type="submit" className="btn" disabled={busy || reason.trim().length < 4}>
          {busy ? 'Opening…' : 'Open dispute'}
        </button>
        <button type="button" className="btn btn--quiet" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/**
 * Photographs, as links.
 *
 * The same shape the storefront photo already uses: uploads land when blob
 * storage is wired, and the field a reader renders is the same either way.
 */
export function EvidenceFields({ evidence, onChange }: {
  evidence: EvidenceDraft[];
  onChange: (next: EvidenceDraft[]) => void;
}) {
  return (
    <div className="stack">
      {evidence.map((item, index) => (
        <div className="field-row" key={index}>
          <label className="field">
            <span>Photo link</span>
            <input value={item.url} inputMode="url" placeholder="https://…"
              onChange={(e) => onChange(evidence.map((entry, i) => (i === index ? { ...entry, url: e.target.value } : entry)))} />
          </label>
          <label className="field">
            <span>What it shows</span>
            <input value={item.caption}
              onChange={(e) => onChange(evidence.map((entry, i) => (i === index ? { ...entry, caption: e.target.value } : entry)))} />
          </label>
        </div>
      ))}
      {evidence.length < 8 && (
        <button type="button" className="btn btn--quiet btn--sm" style={{ justifySelf: 'start' }}
          onClick={() => onChange([...evidence, { url: '', caption: '' }])}>
          <Icon name="plus" size={13} /> Add a photo
        </button>
      )}
    </div>
  );
}

/**
 * What each side said about the other. A review shows as soon as it is
 * written; one side does not wait for the other.
 */
function ReviewPanel({ state, onDone }: { state: OrderState; onDone: () => Promise<void> }) {
  const mine = state.myReview;
  const [editing, setEditing] = useState(false);
  // No stars picked until the reviewer picks them: a form that opens at five
  // nudges every review to five.
  const [rating, setRating] = useState(mine?.rating ?? 0);
  const [body, setBody] = useState(mine?.body ?? '');
  const [photos, setPhotos] = useState<string[]>(mine?.photoUrls ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [thanked, setThanked] = useState(false);
  const [tried, setTried] = useState(false);

  const other = state.side === 'buyer' ? 'the seller' : 'the buyer';
  const showForm = !mine || editing;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setTried(true);
    if (rating === 0) { setError('Pick a rating from 1 to 5 stars.'); return; }
    if (!reviewWordsOk(body)) return;
    setBusy(true);
    setError(null);
    try {
      const fresh = !mine;
      if (mine) await api.editReview(state.order.id, rating, body.trim(), photos);
      else await api.reviewOrder(state.order.id, rating, body.trim(), photos);
      keepReviewPhotos(photos);
      setEditing(false);
      await onDone();
      if (fresh) setThanked(true);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save that review.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card card--pad stack" id="order-review">
      {thanked && (
        <SuccessMoment title="Thanks for the review" detail={'★'.repeat(rating) + '☆'.repeat(5 - rating)}
          body={`It helps the next person decide - and raises your own trust on Figmark.`}
          onClose={() => setThanked(false)} />
      )}
      <h2 style={{ margin: 0, fontSize: 'var(--t-md)' }}>How did it go?</h2>
      <Link to={`/listing/${state.order.listingId}`} className="revitem">
        <span className="revitem__name">{state.order.itemName}</span>
        <span className="revitem__tag">{state.side === 'buyer' ? 'Verified purchase' : 'Verified sale'}</span>
      </Link>
      {!mine && (
        <p className="repnote">
          ⭐ Review it now, while it is fresh. Your review goes up as soon as you post it, and every review you
          leave counts toward your quests and tier. Your own trust score comes from {state.side === 'buyer' ? "the shop's" : "the buyer's"} rating of you.
        </p>
      )}

      {showForm ? (
        <form className="form" onSubmit={submit}>
          <label className="field">
            <span>Rating</span>
            <div className="row" role="radiogroup" aria-label="Rating">
              {[1, 2, 3, 4, 5].map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={rating === value}
                  aria-label={`${value} out of 5`}
                  className={`starbtn${value <= rating ? ' is-on' : ''}`}
                  onClick={() => setRating(value)}
                >
                  ★
                </button>
              ))}
            </div>
            {rating === 0 && <span className="field__hint">Tap a star to rate.</span>}
          </label>
          <ReviewWords value={body} onChange={setBody} label="What would you tell the next person?" forceHint={tried}
            placeholder={state.side === 'buyer' ? 'What arrived, how it was packed, how the shop kept you posted…' : 'Did they pay on time, reply quickly, collect without fuss…'}
            hint="Visible right away, and you can change the rating or the words whenever you like." />
          <div className="field">
            <span>Photos <small className="faint">· optional, up to {REVIEW_PHOTO_MAX}</small></span>
            <ReviewPhotoPicker value={photos} onChange={setPhotos} disabled={busy} />
          </div>
          {error && <ErrorNotice message={error} />}
          <div className="row">
            <button type="submit" className="btn" disabled={busy || rating === 0 || !reviewWordsOk(body)}>
              {busy ? 'Saving…' : mine ? 'Save changes' : 'Post review'}
            </button>
            {mine && (
              <button type="button" className="btn btn--quiet" disabled={busy}
                onClick={() => { setEditing(false); setRating(mine.rating); setBody(mine.body); setPhotos(mine.photoUrls ?? []); }}>
                Cancel
              </button>
            )}
          </div>
        </form>
      ) : (
        <>
          <div className="row">
            <Stars value={mine!.rating} />
            <span className="faint">your rating of {other}{mine!.editedAt ? ' · edited' : ''}</span>
          </div>
          {mine!.body && <p className="muted">{mine!.body}</p>}
          <ReviewPhotoStrip photos={mine!.photoUrls} about={state.order.itemName} />
          <div className="row">
            <button type="button" className="btn btn--quiet btn--sm" onClick={() => setEditing(true)}>
              Edit review
            </button>
            <ReportButton targetType="review" targetId={mine!.id} parentId={mine!.subjectId} mine />
          </div>
        </>
      )}

      <div className="detail__section">
        <h3>What {other} said</h3>
        {state.theirReview ? (
          <>
            <Stars value={state.theirReview.rating} />
            {state.theirReview.body && <p className="muted">{state.theirReview.body}</p>}
            <ReviewPhotoStrip photos={state.theirReview.photoUrls} about={state.order.itemName} />
            <ReportButton targetType="review" targetId={state.theirReview.id}
              parentId={state.theirReview.subjectId} mine={false} />
          </>
        ) : (
          <p className="faint">Nothing yet. It shows here as soon as {other} posts it.</p>
        )}
      </div>
      {/* The shop is reviewed above, as always; the item itself on its Product DNA, where you show as an owner. */}
      {state.side === 'buyer' && <ReviewItemLink listingId={state.order.listingId} pieces={state.order.pieces?.map((piece) => piece.id)} />}
    </div>
  );
}

/**
 * Show the shop's followers what arrived.
 *
 * A photo and a line, posted in the shop's channel with the item attached, so
 * the next buyer sees it really turned up and can buy one from there. No
 * rating: that stays in the blind review above.
 */
function UnboxingPanel({ order, onDone }: { order: Order; onDone: () => Promise<void> }) {
  const [photo, setPhoto] = useState<string | null>(null);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (order.unboxingPostId) {
    return (
      <div className="card card--pad row">
        <Icon name="check" size={16} />
        <span>You shared what arrived.</span>
        <Link to={`/social/p/${encodeURIComponent(order.sellerId)}/${encodeURIComponent(order.unboxingPostId)}`}>See the post</Link>
      </div>
    );
  }

  async function share(event: FormEvent) {
    event.preventDefault();
    if (!photo) return;
    setBusy(true);
    setError(null);
    try {
      await api.shareUnboxing(order.id, body.trim(), [photo]);
      await onDone();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not share that.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card card--pad stack" onSubmit={share}>
      <h2 style={{ margin: 0, fontSize: 'var(--t-md)' }}>Show off what arrived</h2>
      <p className="faint">A photo in the shop&apos;s channel, with the item attached. No rating — that stays in your review.</p>
      <ProofPicker value={photo} onChange={setPhoto} />
      <label className="field">
        <span>A line about it</span>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2} maxLength={1000}
          placeholder="Optional. How it looks in hand." />
      </label>
      {error && <ErrorNotice message={error} />}
      <button type="submit" className="btn" style={{ justifySelf: 'start' }} disabled={busy || !photo}>
        {busy ? 'Sharing…' : 'Share to the shop\'s channel'}
      </button>
    </form>
  );
}

/** A rating, as the shape everyone already reads without a legend. */
function Stars({ value }: { value: number }) {
  return (
    <span className="stars" aria-label={`${value} out of 5`}>
      {'★'.repeat(value)}
      <span className="stars__off">{'☆'.repeat(5 - value)}</span>
    </span>
  );
}

/** What a checkout for a pre-order spot is: when it comes, what if it does not fill, how full it is. */
function PreOrderSummary({ pre }: { pre: OrderPreOrder }) {
  const ahead = pre.stage === 'going';
  const toGo = ahead ? 0 : Math.max(0, pre.threshold - pre.joined);
  return (
    <div className="card card--pad presum">
      <p className="presum__head">🎟 <b>Pre-order</b> · {pre.joined} of {pre.threshold} spots booked{toGo > 0 ? ` · ${toGo} to go` : ' · going ahead'}</p>
      <ul className="presum__list">
        <li>{pre.released ? 'Already released.' : pre.release ? <>Expected to release around <b>{pre.release}</b>.</> : 'Release date to be announced.'}</li>
        {toGo > 0 && <li>Bookings close <b>{formatDateTime(pre.cutoffAt)}</b>. If it does not fill, you are refunded in full.</li>}
        <li>Your spot is booked once the seller confirms your payment - an advance or the full price. After that it cannot be cancelled.</li>
      </ul>
    </div>
  );
}

/** It actually went out, rather than being called off before it could. */
function wasSent(order: Order): boolean {
  return Boolean(order.checkpoints?.dispatched || order.checkpoints?.delivered || order.completedAt || order.shipment?.awb);
}

/** Dispatched, delivered or closed: the address is on the parcel now. */
function shipLocked(order: Order): boolean {
  return isStopped(order.status) || wasSent(order);
}

/** The address the shop packs for, with the buyer's name opening their history. */
function SellerShipTo({ order, name, handle, onOpen, onDone }: {
  order: Order; name: string; handle: string | null; onOpen: () => void; onDone: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const first = name.split(' ')[0] || name;
  const check = order.addressCheck ?? null;
  // One unanswered request at a time; a reminder only after five hours.
  const waiting = Boolean(addressAskOpensAt(check));

  /* One tap: a message in the chat the two already share, with a button to the
     order, and the order marked as asked so the buyer's page shows a confirm. */
  const ask = async () => {
    if (!handle) return;
    setBusy(true);
    try {
      const to = order.shipTo;
      if (!to) {
        // No address: one message about every order they have open here, with a button to Shipping details.
        await api.askCustomerAddress(order.buyerId, order.sellerId);
        toast(`Asked ${first} for a delivery address. Their answer shows here and in your messages.`, 'ok');
        onDone();
        return;
      }
      // Marked first: the server refuses a second ask while the first is unanswered.
      await api.addressCheck(order.id, 'ask');
      const text = `Hi ${first}, before I ship "${order.itemName}", can you confirm this address is correct and that parcels can be delivered there?\n\n`
        + `${to.name}\n${addressLines(to).join('\n')}\nPhone: ${to.phone}${to.altPhone ? ` / ${to.altPhone}` : ''}\n\n`
        + 'Open the order to confirm it, or pick another address.';
      await api.messageAboutOrder(handle, text, order.id);
      toast(`Asked ${first} to confirm the address. Their answer shows here and in your messages.`, 'ok');
      onDone();
    } catch (err) {
      toast(err instanceof ApiRequestError ? err.message : 'The message did not send. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card card--pad shipto" aria-label="Ship to">
      <header className="shipto__head">
        <span className="shipto__icon" aria-hidden="true"><Svg name="home" size={15} /></span>
        <h2 className="shipto__title">Ship to{order.shipTo?.label ? <span className="badge">{order.shipTo.label}</span> : null}</h2>
        <button type="button" className="btn btn--sm btn--quiet" onClick={onOpen}>About {first}</button>
      </header>
      {order.shipTo
        ? <AddressText address={order.shipTo} />
        : <p className="muted" style={{ margin: 0 }}>{name} has not added a delivery address yet.</p>}
      {check?.confirmedAt ? (
        <p className="shipcheck shipcheck--ok"><Icon name="check" size={14} /> {first} confirmed this address {timeAgo(check.confirmedAt)}.</p>
      ) : check?.askedAt ? (
        <p className="shipcheck"><Svg name="clock" size={14} /> Asked {first} {order.shipTo ? 'to confirm' : 'for an address'} {timeAgo(check.askedAt)} - waiting for an answer.{waiting ? ' You can remind them after 5 hours.' : ''}</p>
      ) : null}
      {!isStopped(order.status) && !shipLocked(order) && !waiting && (
        <button type="button" className="btn btn--sm shipcheck__ask" disabled={busy || !handle} onClick={() => void ask()}
          title={handle ? undefined : 'This buyer has no handle to message yet.'}>
          <Icon name="message" size={14} />
          {busy ? 'Sending…' : check?.askedAt ? `Ask ${first} again` : order.shipTo ? `Ask ${first} to confirm the address` : `Ask ${first} for an address`}
        </button>
      )}
    </section>
  );
}
