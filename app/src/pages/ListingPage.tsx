import { HAS_KEYBOARD } from '../keyboard';
import { CreditChip } from '../components/Billing';
import { ProBadge } from '../components/ProBadge';
import { OffersBlock } from '../components/OffersBlock';
import { viewSourceFor } from '../cameFrom';
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { onDealChanged } from '../live';
import { ApiRequestError, api, type ListingDetail, type PreOrderRoster, type WaitlistEntry } from '../api';
import { Avatar, Icon, Modal, PersonLink, Thumb, useConfirm, PageError, PageMissing } from '../components/ui';
import { useToast } from '../components/Feedback';
import { rememberViewed } from '../recentViews';
import { PageLoading } from '../components/Feedback';
import { SuccessMoment, firstTime } from '../components/SuccessMoment';
import { ServiceNudge } from '../components/ServiceCards';
import { haptic } from '../haptics';
import { useNoIndex } from '../components/PageTitle';
import { BackLink } from '../components/ScrollManager';
import { useSave } from '../components/useSave';
import { Canopy, DetailBlocks, Gallery, Urgency } from '../components/ListingBlocks';
import { Svg } from '../components/BlockIcons';
import { PieceBoard, piecesCount } from '../components/Pieces';
import { HeartPop, PixelHeart } from '../components/PixelHeart';
import { ProtectedNote, SellerTick } from '../components/Trust';
import { ListingPosts } from '../components/ListingPosts';
import { ListingDna } from '../components/DnaKit';
import { cameFromListing } from '../dnaCameFrom';
import { Glyph, RarityRibbon } from '../components/Quest';
import { BumpHelp, InfoTip, useBump } from '../components/QuestKit';
import { listingRarity } from '@shared/quest';
import { REACTION_META, type ReactionKind } from '@shared/social';
import { buzzOf, type OwnerReviews } from '../buzz';
import type { Listing } from '@shared/models';
import { CONDITION_BUCKETS, factsOf, pieceFactsLine } from '@shared/catalog';
import { etaLabel } from '@shared/delivery-eta';
import { confirmLabel } from '@shared/customers';
import { FillKey, FillMeter } from '../components/FillMeter';
import { brandHueFor, daysUntil, formatDate, formatDateTime, formatMoney, timeAgo } from '../format';
import { PreOrderRules, ReleaseFields, isoInDays } from '../components/ListingForm';
import { FULL_RULE_LABELS, SHORT_RULE_LABELS, allowsMultiple, isTakingBookings, monthIso, monthOf, releaseLine, releaseWindow, waitlistDecideBy, waitlistPayLabel } from '@shared/preorder';
import { PRE_BUTTON, PRE_CHIP, PreStatusLine, PriceMath, preModeOf, type PreMode } from '../components/PreOrderBits';
import { ifItFills, priceLine } from '../preorderPrice';
import { itemPrefill } from '../itemPrefill';
import { useSession } from '../session';
import { useBelowLater } from '../belowLater';
import { shopStatusMessage } from '@shared/shop-status';
import { advanceDueMinor, hasAdvance, isExpired, isMultiple } from '@shared/payments';
import { StockChip } from '../components/MoneyParts';
import { AffiliateCard, ReferredBy, SimilarItems, prefetchSimilar } from '../components/Affiliate';
import { ShippingLine } from '../components/Offers';
import { AFFILIATE_PARAM } from '@shared/affiliate';
import { shopBadge, useShareSheet, type ShareSpec } from '../components/ShareKit';
import { themeOf } from '../components/momentCard';
import { ShopDriveBanner, SpreadNudge, SpreadStudio } from '../components/SpreadKit';
import { PayCard } from '../components/PayClock';
import { WaitlistDecide } from '../components/WaitlistDecide';
import { CalcIcon } from '../components/CalcIcon';
import { openFloatingCalc, useFloatingCalc } from '../components/FloatingCalcFab';
import { sheetTotal } from '@shared/profit';
import '../styles/ListingPage.css';

/** The shop's own editor: only fetched when the shop opens it. */
/* The seller's own tools: nobody else's phone fetches them. */
const DnaCheckFlow = lazy(() => import('../components/DnaCheck').then((module) => ({ default: module.DnaCheckFlow })));
const ItemCostDialog = lazy(() => import('../components/ItemCostDialog').then((module) => ({ default: module.ItemCostDialog })));
const EditListingDialog = lazy(() => import('../components/Buy').then((module) => ({ default: module.EditListingDialog })));

/** What each verification tier means, in a line. */
const TIER_NOTES: Record<string, string> = {
  unverified: 'Not verified yet',
  verified: 'Aadhaar and mobile checked',
  pro: 'Business registration checked',
};

/** An item that is gone: what is like it, and the shop it came from, instead of a dead end. */
function MissingItem({ id }: { id: string }) {
  useNoIndex();
  const [shop, setShop] = useState<{ handle: string; name: string } | null>(null);
  useEffect(() => {
    let live = true;
    void api.similar(id).then((found) => live && setShop(found.shop ?? null)).catch(() => undefined);
    return () => { live = false; };
  }, [id]);
  return (
    <>
      <PageMissing title="This item is not here">
        It may have been taken down, or the link is wrong or cut short.
        {shop && <> <Link className="textlink" to={`/@${shop.handle}`}>See what else {shop.name} has</Link></>}
      </PageMissing>
      <div className="page page--under"><SimilarItems listingId={id} /></div>
    </>
  );
}

export function ListingPage() {
  const { id = '' } = useParams();
  const below = useBelowLater();
  const { user, gate } = useSession();
  const navigate = useNavigate();
  const bumpItem = useBump();
  // Anything here a guest reaches for opens the sign-in popup; they stay on this item.
  const lock = user ? '' : ' is-locked';
  const lockMark = user ? null : <span className="lockmark" aria-hidden="true">🔒</span>;
  // Who sent them here, if anybody. Carried into the order so
  // whoever recruited them is credited for it - the only thing that makes
  // sharing a group-buy worth a person's own reputation.
  const [params] = useSearchParams();
  const via = params.get('via');
  // Arrived from a post's Buy button: the post gets the credit for the sale.
  const fromPost = (() => {
    const [channelId, postId] = (params.get('post') ?? '').split(':');
    return channelId && postId ? { channelId, postId } : null;
  })();
  // An affiliate's signed link. The server checks it and remembers it against
  // this account, so it is passed through rather than trusted here.
  const ref = params.get(AFFILIATE_PARAM);

  const [data, setData] = useState<ListingDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The server said there is no such item (or none this reader may see): not a failure to retry. */
  const [missing, setMissing] = useState(false);
  /** What the last press said, and whether it went through. */
  const [action, setAction] = useState<{ text: string; ok: boolean } | null>(null);
  const [quantity, setQuantity] = useState(1);
  const { confirm, dialog: confirmDialog } = useConfirm();
  // How many the buy button buys, as drawn - worked out further down; read when buying.
  const qtyRef = useRef(1);
  /** The offer whose details and terms are open, from the row or the wholesale callout. */
  const [busy, setBusy] = useState(false);
  /** On a listing sold piece by piece, "Pick & buy" (or the shop's "See the listings") opens the photo to pick from, as a popup. */
  const [boardOpen, setBoardOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  // The shop's own costs for this item, opened from its buy box.
  const [costing, setCosting] = useState(false);
  const checkRef = useRef<HTMLDivElement>(null);
  // Opened from "is it on the right product?": the check is shown, scrolled to.
  const wantsCheck = params.get('dna') === 'check';
  // Its product page asks about this item first: "the item you came from".
  useEffect(() => { if (id) cameFromListing(id); }, [id]);
  useEffect(() => {
    if (!wantsCheck) return undefined;
    const timer = window.setTimeout(() => checkRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 900);
    return () => window.clearTimeout(timer);
  }, [wantsCheck, data !== null]); // eslint-disable-line react-hooks/exhaustive-deps -- once the page is drawn
  // Just published from the Sell screen: the moment it goes live gets marked.
  const location = useLocation();
  const [live, setLive] = useState<{ first: boolean } | null>(() =>
    (location.state as { published?: boolean } | null)?.published ? { first: firstTime('listing') } : null);
  useEffect(() => {
    // Said once: a refresh or a return to this item does not say it again.
    if (live) navigate(location.pathname + location.search, { replace: true, state: null });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only on arrival
  }, []);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    setMissing(false);
    setAction(null);
    setQuantity(1);
    setDealEdited(false);
    // The shelf under the item is asked for at the same time, not after.
    if (id) void prefetchSimilar(id).catch(() => undefined);
    void api
      .listing(id, ref, viewSourceFor(params))
      .then((result) => !cancelled && setData(result))
      .catch((err: Error) => {
        if (cancelled) return;
        if (err instanceof ApiRequestError && err.status === 404) setMissing(true);
        else setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- where they came from is read once, as the item opens
  }, [id, ref]);

  // A private deal its buyer has open: when the shop edits it, the page becomes
  // the new deal and says so, rather than selling the old one until a reload.
  const [dealEdited, setDealEdited] = useState(false);
  const dealFor = data && !data.isOwn && data.listing.privateFor && data.listing.privateFor === user?.id ? data.listing.id : null;
  const dealStamp = data?.listing.dealEditedAt ?? null;
  useEffect(() => {
    if (!dealFor) return undefined;
    return onDealChanged(dealFor, async () => {
      if ((await api.dealStamp(dealFor)).editedAt === dealStamp) return;
      setData(await api.listing(dealFor));
      setQuantity(1);
      setAction(null);
      setDealEdited(true);
    });
  }, [dealFor, dealStamp]);

  // Remembered on this device for the Shop tab's "Recently viewed" - never somebody else's private deal.
  useEffect(() => {
    if (!data || data.isOwn || data.listing.privateFor) return;
    const { listing } = data;
    const photo = [...(listing.photos ?? [])].sort((a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary)))[0];
    rememberViewed({ id: listing.id, title: listing.title, priceMinor: listing.priceMinor, currency: listing.currency, photo: photo?.url || null });
  }, [data?.listing.id]); // eslint-disable-line react-hooks/exhaustive-deps -- once per item opened

  const toast = useToast();
  const [offering, setOffering] = useState(false);
  // The buy box out of sight: its price and button follow along at the bottom.
  const boxRef = useRef<HTMLDivElement>(null);
  const [boxGone, setBoxGone] = useState(false);
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    // Only once the box has gone up past the top: while it is still further
    // down the page, the bar would sit over the title and photos above it.
    const watch = new IntersectionObserver(([entry]) =>
      setBoxGone(entry ? !entry.isIntersecting && entry.boundingClientRect.top < 0 : false));
    watch.observe(box);
    return () => watch.disconnect();
  }, [data !== null]); // eslint-disable-line react-hooks/exhaustive-deps -- once the box exists

  const onSaved = useCallback((liked: boolean) => setData((prev) => (prev ? { ...prev, liked } : prev)), []);
  const [liked, toggleLike] = useSave(id, data?.liked ?? false, onSaved);
  // A save throws a burst of pixel hearts, as on the shop's cards; taking one back drops a grey one.
  const [heartPop, setHeartPop] = useState<{ id: number; gain: boolean } | null>(null);
  const shareSheet = useShareSheet();
  // Spread the word, started from the moment an item goes live.
  const [spreading, setSpreading] = useState(false);
  // The Product DNA this item belongs to, so the seller's thread can point there.
  const [dnaId, setDnaId] = useState<string | null>(null);
  // The product's owners' reviews, which count toward the mood under the title.
  const [dnaReviews, setDnaReviews] = useState<OwnerReviews | null>(null);

  const [floatingOn] = useFloatingCalc();

  if (missing) return <MissingItem id={id} />;
  if (error) return <PageError message={error} />;
  if (!data) return <PageLoading label="Loading the item" shape="listing" />;

  const { listing, seller, comments } = data;
  // A shop that is paused or closed takes no orders: Buy is greyed out and says why.
  // So is one with nowhere to send the money: every way to pay would be off at checkout.
  // What this shop keeps the reader out of.
  const barred = new Set(data.restricted ?? []);
  const shut = !data.isOwn && barred.has('buy') ? { state: 'banned' as const, until: null }
    : !data.isOwn && seller?.orderState && seller.orderState !== 'open'
    ? { state: seller.orderState, until: seller.orderUntil ?? null }
    : !data.isOwn && seller?.takesPayment === false ? { state: 'nopay' as const, until: null }
    : null;
  // The primary photo first, then the rest in the order they were added.
  const rarity = listingRarity(listing);
  // Condition in the category's own words, and whether it is the real thing.
  const facts = factsOf(listing);
  const photos = [...(listing.photos ?? [])]
    .sort((a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary)))
    .map((photo) => photo.url)
    .filter((url): url is string => Boolean(url));

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(true);
    setAction(null);
    try {
      await fn();
      if (label) setAction({ text: label, ok: true });
    } catch (err) {
      haptic('error');
      setAction({ text: err instanceof ApiRequestError ? err.message : 'Something went wrong.', ok: false });
    } finally {
      setBusy(false);
    }
  }

  // Buying opens the checkout; it does not complete a purchase. The order is
  // created unpaid, which is what makes the next screen possible at all - how
  // to pay is a question about a specific order, and the two answers differ in
  // who ends up holding the money. Landing the buyer on their purchases list
  // instead skipped that question entirely and left an unpaid order behind
  // looking like a completed one.
  const pieces = listing.pieces ?? [];
  const byPiece = pieces.length > 0;
  const describePiece = (piece: { condition?: string; authenticity?: string }) => pieceFactsLine(listing.category, listing.attributes, piece);
  const openBoard = () => {
    haptic('tap');
    setBoardOpen(true);
  };
  const buy = () =>
    byPiece ? openBoard() : run('', async () => {
      haptic();
      const placed = await api.order(listing.id, qtyRef.current, via, ref, fromPost);
      navigate(`/order/${placed.order.id}`);
    });
  // Pieces ticked on the photo: one checkout for all of them, or the cart.
  const buyPieces = (ids: string[], to: 'checkout' | 'cart') =>
    run('', async () => {
      haptic();
      const placed = await api.order(listing.id, 1, via, ref, fromPost, ids);
      setBoardOpen(false);
      if (to === 'checkout') {
        navigate(`/order/${placed.order.id}`);
        return;
      }
      window.dispatchEvent(new Event('figmark:cart'));
      toast(`${placed.order.itemName} ${ids.length === 1 ? 'is' : 'are'} in your cart.`, 'ok');
    });

  // Into the cart and stay here: the order is made unpaid, exactly as Buy now
  // makes it, and waits in the cart until it is paid or booked.
  const addToCart = () =>
    byPiece ? openBoard() : run('', async () => {
      haptic();
      await api.order(listing.id, qtyRef.current, via, ref, fromPost);
      window.dispatchEvent(new Event('figmark:cart'));
      toast(`${listing.title} is in your cart.`, 'ok');
    });

  const toggleFollow = () =>
    run('', async () => {
      if (!seller) return;
      const result = await api.follow(seller.id);
      setData((prev) => (prev ? { ...prev, following: result.following } : prev));
    });

  // Spends a bump point; with none left, useBump goes to the quests that earn them.
  const bump = () =>
    run('', async () => {
      const result = await bumpItem(listing);
      if (result) setAction({ text: `Top of the feed for 24 hours. ${result.bumps} bump point${result.bumps === 1 ? '' : 's'} left.`, ok: true });
    });

  const shareSpec = listingShareSpec(data);
  // A link that takes money off is the price this reader pays.
  const linkOff = data.affiliate?.referredBy && !data.isOwn ? data.affiliate.buyerOffMinor ?? 0 : 0;

  const inStock = isMultiple(listing) || listing.quantityAvailable > 0;
  /** Why Buy is off: the shop's pause or closure, or nowhere to send the money. */
  const shutMessage = (why: NonNullable<typeof shut>) => (why.state === 'banned'
    ? 'This shop is not taking orders from you.'
    : why.state === 'nopay'
    ? 'This shop has not added its payment details yet, so nothing here can be paid for. Save it or message the shop - you can buy once it is set up.'
    : shopStatusMessage(why));
  // Out of stock only while the shop checks a buyer's "I paid": reserved, not sold.
  const reserved = !inStock && Boolean(data.paymentCheck);
  // Everything left is set aside for somebody paying the seller right now.
  const heldByOther = Boolean(data.stockHold?.blocked && !data.stockHold.mine && !data.isOwn);
  // What can be bought from here at all: not the shop's own, not taken down or expired.
  const buyable = !data.isOwn && listing.status !== 'archived' && !isExpired(listing);
  // What one unit cost the shop - only ever sent to the shop itself.
  const costMinor = sheetTotal(listing.costSheet);
  // A full pre-order with the waitlist on: buyers join the waitlist instead of
  // buying, until the seller accepts them - then they buy their place.
  const pre = data.preOrder;
  // Spots nobody has: not booked, not held by an order waiting on payment, and
  // not held for somebody the seller accepted off the waitlist.
  const placesLeft = pre ? Math.max(0, pre.preOrder.toGo - pre.preOrder.awaitingCount
    - (pre.preOrder.whenFull === 'waitlist' ? pre.preOrder.acceptedCount : 0)) : 0;
  const accepted = Boolean(pre?.mine?.accepted);
  // What a buyer can do with this pre-order right now - one answer, so the
  // chip, the status line and the button never disagree.
  const preMode: PreMode | null = !listing.preOrder || !pre ? null : preModeOf(pre, listing.preOrder, placesLeft, data.isOwn);
  // A pre-order: one spot each unless the seller allows more - never past the
  // spots left while a waitlist waits behind them, and an accepted buyer buys
  // what they were accepted for. Anything else: up to what is left.
  const maxQuantity = listing.preOrder
    ? !allowsMultiple(listing.preOrder) ? 1
      : accepted ? Math.max(1, pre?.mine?.acceptedUnits ?? 1)
      : pre && pre.preOrder.whenFull !== 'keep_open' ? Math.max(1, Math.min(20, placesLeft))
      : 20
    : isMultiple(listing) ? 20 : Math.min(20, listing.quantityAvailable);
  // Never more than can be bought: a stepper left at 3 when 2 are free is a dead end at checkout.
  // Accepted off the waitlist: exactly the spots the seller accepted, no more and no fewer.
  const acceptedUnits = accepted ? Math.max(1, pre?.mine?.acceptedUnits ?? 1) : 0;
  const qty = accepted ? acceptedUnits : Math.min(quantity, maxQuantity);
  qtyRef.current = qty;
  const waitlistMode = preMode === 'waitlist';
  // Bookings closed, paused, or full with nobody more taken: nothing to buy.
  const bookingsClosed = preMode === 'closed' || preMode === 'deciding' || preMode === 'full' || preMode === 'held';
  const onWaitlist = pre?.mine?.waitlisted ?? null;
  const toggleWaitlist = () =>
    run('', async () => {
      // Leaving gives up a place in line, so it is asked once - a double tap should not lose it.
      if (onWaitlist && !(await confirm({ title: 'Leave the waitlist?', body: `You are #${onWaitlist} in line. If you leave and join again, you go to the back.`, action: 'Leave the waitlist', danger: true }))) return;
      haptic();
      const roster = await api.toggleWaitlist(listing.id, qty);
      setData((prev) => (prev ? { ...prev, preOrder: roster } : prev));
      toast(roster.mine?.waitlisted ? `You are on the waitlist, #${roster.mine.waitlisted}.` : 'You left the waitlist.', 'ok');
    });
  const waitlistLabel = onWaitlist ? `On the waitlist · #${onWaitlist}` : 'Join the waitlist';
  // The money, as the server will work it out: price × quantity, the offer, and - while it fills - what filling saves. Shipping is paid later, so it is shown but not added.
  const linePrice = priceLine({
    unitPriceMinor: Math.max(100, listing.priceMinor - linkOff), quantity: qty,
    shippingPerItemMinor: listing.shippingMinor, shippingBands: listing.shippingBands, offers: listing.offers,
    filled: Boolean(listing.preOrder?.filledAt || listing.preOrder?.proceededShortAt), booked: pre?.preOrder.committed ?? 0,
  });
  const fills = listing.preOrder && pre && (pre.preOrder.state === 'open' || pre.preOrder.state === 'nearly')
    ? ifItFills({
        unitPriceMinor: Math.max(100, listing.priceMinor - linkOff), quantity: qty,
        shippingPerItemMinor: listing.shippingMinor, shippingBands: listing.shippingBands, offers: listing.offers,
        booked: pre.preOrder.committed,
      }, pre.preOrder.fillThreshold)
    : null;
  const unitWord = listing.preOrder ? (qty === 1 ? 'spot' : 'spots') : (qty === 1 ? 'item' : 'items');
  const buyLabel = listing.preOrder
    ? `${accepted ? 'Pay for' : 'Buy'} ${qty} ${unitWord} · ${formatMoney(linePrice.totalMinor, listing.currency)}`
    : `Buy now · ${formatMoney(linePrice.totalMinor, listing.currency)}`;

  const buyBox = (
    <div className="buybox rise" style={{ ['--i' as string]: 1 }} ref={boxRef}>
      <div className="buybox__top">
        {linkOff > 0 ? (
          <span className="buybox__price">
            {formatMoney(Math.max(100, listing.priceMinor - linkOff), listing.currency)}{' '}
            <s className="buybox__was">{formatMoney(listing.priceMinor, listing.currency)}</s>
          </span>
        ) : <span className="buybox__price">{byPiece && <small className="buybox__from">from </small>}{formatMoney(listing.priceMinor, listing.currency)}</span>}
        {/* Places nobody can book are not "left": once bookings close the count
            would only contradict the "Bookings closed" button below it. */}
        {listing.preOrder && pre && preMode
          ? <span className={`pochip pochip--${preMode}`}>{PRE_CHIP[preMode](placesLeft)}</span>
          : byPiece && listing.quantityAvailable > 0
          ? <span className="badge badge--accent">{piecesCount(pieces)}</span>
          : isMultiple(listing) || listing.quantityAvailable > 0
          ? <StockChip listing={listing} />
          : reserved ? <span className="badge badge--warn" title="A buyer says they paid; the shop is checking it">Reserved</span>
          : <span className="badge badge--danger">Sold out</span>}
      </div>
      {pre && preMode && <PreStatusLine pre={pre} mode={preMode} placesLeft={placesLeft} own={data.isOwn} />}
      {/* When it comes, as two small facts rather than one long sentence. A
          pre-order waiting on its release counts the days from then, in a
          window, never a day. */}
      {(listing.deliveryEta || listing.preOrder) && (() => {
        const window = listing.preOrder && !listing.preOrder.released ? releaseWindow(listing.preOrder.releaseAt) : null;
        return (
          <div className="buyfacts">
            {listing.deliveryEta && (
              <div className="buyfact">
                <span className="buyfact__icon"><Svg name="ship" size={16} /></span>
                <span className="buyfact__text">
                  <small>Arrives in</small>
                  <b>{etaLabel(listing.deliveryEta)}</b>
                  <em>{window ? 'after the release' : 'from the order'}</em>
                </span>
              </div>
            )}
            {listing.preOrder && (
              <div className="buyfact buyfact--release">
                <span className="buyfact__icon"><Svg name="calendar" size={16} /></span>
                <span className="buyfact__text">
                  <small>Release</small>
                  <b>{listing.preOrder.released ? 'Out now' : window ? window.label : 'To be announced'}</b>
                  <em>{listing.preOrder.released ? 'already released' : 'tentative'}</em>
                </span>
              </div>
            )}
          </div>
        );
      })()}
      {/* Shipping is said beside the price and never added to it. */}
      <ShippingLine shippingMinor={listing.shippingMinor} offers={listing.offers} currency={listing.currency} bands={listing.shippingBands} />
      {hasAdvance(listing) ? (
        <p className="buybox__adv">
          <Svg name="coin" size={15} />
          <span>
            {listing.preOrder ? 'Deposit' : 'Book with'} <b>{formatMoney(advanceDueMinor(listing.priceMinor, listing), listing.currency)}</b>
            {listing.advanceFlatMinor ? (listing.preOrder ? ' per spot' : ' per item') : ` (${listing.advancePercent}%)`} now, the rest {listing.preOrder ? 'when it goes ahead' : 'later'}
          </span>
        </p>
      ) : null}

      {/* Every offer and the shop's loyalty card, in one block. */}
      <OffersBlock offers={listing.offers} priceMinor={listing.priceMinor} currency={listing.currency}
        quantity={quantity} sellerId={listing.sellerId} listingId={listing.id} />

      {action && <p className={`notice ${action.ok ? 'notice--ok' : 'notice--error'}`}>{action.text}</p>}

      {data.isOwn ? (
        <div className="buybox__acts buybox__acts--own">
          <button className="btn buybox__buy" onClick={() => setEditing(true)}>
            {/* A pre-order comes back by reopening its bookings, in its panel below, not by this edit. */}
            {listing.privateFor && listing.status === 'active' ? (isExpired(listing) ? 'Edit and reopen the deal' : 'Edit the deal') : isExpired(listing) && !listing.preOrder ? 'Make available again' : 'Edit, quantity or delete'}
          </button>
          {byPiece && photos[0] && (
            <button type="button" className="btn btn--ghost buybox__see" onClick={openBoard}>
              <Svg name="tag" size={15} /> See the listings
            </button>
          )}
          {/* A private deal is never in the feed, so there is nothing to bump. */}
          {!listing.privateFor && (
            <span className="buybox__bump">
              <button className="buybox__bumpbtn" onClick={() => void bump()} disabled={busy}>
                <span className="buybox__bumpicon" aria-hidden="true"><Glyph name="bolt" size={14} /></span>
                <span className="buybox__bumptext"><b>Bump</b><small>Top of the feed for 24h</small></span>
              </button>
              <InfoTip label="What Bump does"><BumpHelp /></InfoTip>
            </span>
          )}
          {/* The next one of the same thing - another size, colour, or the next
              run - starts from this one instead of an empty form. This item is
              untouched; only a new listing is made. */}
          <button type="button" className="buybox__bumpbtn buybox__bumpbtn--plain" disabled={busy}
            onClick={() => navigate(`/sell?store=${encodeURIComponent(listing.sellerId)}`, {
              state: {
                ...itemPrefill({
                  ...listing, preLotSteps: listing.preLotRoute?.steps,
                  // A pre-order keeps no count of its own; the next one may well be on the shelf.
                  quantityMode: listing.preOrder ? 'fixed' : listing.quantityMode,
                }),
                // A commission is the item's to offer again; a private deal never pays one.
                affiliate: listing.affiliate ?? null,
                copyOf: { id: listing.id, title: listing.title },
              },
            })}>
            <span className="buybox__bumpicon" aria-hidden="true"><Icon name="plus" size={14} /></span>
            <span className="buybox__bumptext"><b>List another</b><small>Starts from this one</small></span>
          </button>
          {/* What it cost the shop. A listing of different items has no one cost: each item's is added when it sells,
              in the profit book, and the calculator gives a quick estimate meanwhile. Only the shop sees it. */}
          {byPiece ? (
            <div className="buybox__costnote">
              <span className="buybox__bumpicon" aria-hidden="true"><CalcIcon /></span>
              <span className="buybox__bumptext">
                <b>What it cost you</b>
                <small>
                  This listing has different items, each with its own cost. Add an item&apos;s cost once it sells, in the
                  profit book. For a quick estimate now, use the calculator{floatingOn ? ' - the button at the bottom right of every screen' : ''}.
                </small>
                <button type="button" className="btn btn--ghost btn--sm buybox__costcalc" onClick={openFloatingCalc}>
                  <CalcIcon /> Quick estimate
                </button>
              </span>
            </div>
          ) : (
          <button type="button" className="buybox__bumpbtn buybox__bumpbtn--plain buybox__costbtn" onClick={() => setCosting(true)}>
            <span className="buybox__bumpicon" aria-hidden="true"><CalcIcon /></span>
            <span className="buybox__bumptext">
              <b>{costMinor > 0 ? 'What it cost you' : 'Add what it cost you'}</b>
              <small>{costMinor > 0
                ? `${formatMoney(costMinor, listing.currency)} a unit · profit ${formatMoney(listing.priceMinor - costMinor, listing.currency)}`
                : 'Detailed costs, for real profit'}</small>
            </span>
          </button>
          )}
        </div>
      ) : listing.status === 'archived' ? (
        <p className="notice notice--warn">The seller has taken this item down. It can no longer be bought.</p>
      ) : isExpired(listing) && !(listing.preOrder && accepted) && !listing.preOrder ? (
        <p className="notice notice--warn">This item has expired and can no longer be bought.</p>
      ) : byPiece && !shut ? null : (
        <div className="buybox__acts">
          {/* More than one to be had: how many, before the checkout opens. */}
          {accepted && !byPiece && acceptedUnits > 1 && (
            <span className="qtystep qtystep--fixed" role="note" aria-label={`${acceptedUnits} spots, as the seller accepted`}
              title="The seller accepted you for exactly this many">
              <b>{acceptedUnits}</b>
            </span>
          )}
          {!accepted && maxQuantity > 1 && !byPiece && !bookingsClosed && (
            <span className="qtystep" role="group" aria-label="Quantity">
              <button type="button" onClick={() => setQuantity(Math.max(1, qty - 1))}
                disabled={busy || qty <= 1} aria-label="One fewer">−</button>
              <b aria-live="polite">{qty}</b>
              <button type="button" onClick={() => setQuantity(Math.min(maxQuantity, qty + 1))}
                disabled={busy || qty >= maxQuantity} aria-label="One more">+</button>
            </span>
          )}
          {/* No purchase on an expired item. The server refuses it too. */}
          {/* Sold piece by piece, Pick & buy floats at the bottom of the screen instead. */}
          {shut ? (
            <button className="btn btn--lg buybox__buy is-shut" disabled aria-describedby="buybox-shut">
              {shut.state === 'banned' ? 'Not available to you' : shut.state === 'paused' ? 'Orders paused' : shut.state === 'nopay' ? 'Not taking payments yet' : 'Shop closed'}
            </button>
          ) : byPiece ? null : bookingsClosed ? (
            <button className="btn btn--lg buybox__buy is-shut" disabled>{PRE_BUTTON[preMode!]}</button>
          ) : waitlistMode ? (
            <button className={`btn btn--lg buybox__buy${onWaitlist ? ' btn--ghost' : ''}${lock}`}
              onClick={gate(() => toggleWaitlist(), 'Sign in to join the waitlist.')} disabled={busy}>
              {busy ? <span className="buybox__opening">Working on it</span> : <>{lockMark}{onWaitlist && <Icon name="check" size={16} />} {waitlistLabel}</>}
            </button>
          ) : (
            <button className={`btn btn--lg buybox__buy${lock}${heldByOther ? ' is-shut' : ''}`} onClick={gate(() => buy(), 'Sign in to buy this item.')}
              disabled={busy || !inStock || heldByOther}>
              {busy ? <span className="buybox__opening">Working on it</span> : heldByOther ? 'Someone is buying this'
                : reserved ? 'Reserved' : <>{lockMark}{buyLabel}</>}
            </button>
          )}
          {!shut && !byPiece && !waitlistMode && !bookingsClosed && (
            <button type="button" className={`btn btn--ghost buybox__cart${lock}`} aria-label="Add to cart" title="Add to cart"
              onClick={gate(() => addToCart(), 'Sign in to add it to your cart.')} disabled={busy || !inStock || heldByOther}>
              <Svg name="cart" size={18} />
            </button>
          )}
        </div>
      )}
      {waitlistMode && !shut && (
        <p className="buybox__note faint">
          {onWaitlist
            ? `Every spot is booked. You are #${onWaitlist} in line - the seller accepts in order, and you hear the moment you move up.`
            : `Every spot is booked. Join the waitlist and the seller can accept you - nothing is charged until you buy.${pre?.preOrder.waitlistPayHours ? ` If accepted, you have until ${waitlistPayLabel(pre.preOrder.waitlistPayHours).toLowerCase()} to pay.` : ' If accepted, you pay before bookings close.'}`}
        </p>
      )}
      {/* The sum, shown before anybody presses anything. */}
      {!data.isOwn && !waitlistMode && !bookingsClosed && !byPiece && (qty > 1 || linePrice.discountMinor > 0 || linePrice.shippingMinor > 0 || fills) && (
        <PriceMath price={linePrice} quantity={qty} unitMinor={Math.max(100, listing.priceMinor - linkOff)} currency={listing.currency}
          fills={fills} spot={Boolean(listing.preOrder)} fillAt={pre?.preOrder.fillThreshold} />
      )}
      {accepted && pre?.mine && (
        <div className="buybox__dibs buybox__accepted">
          <PayCard dueAt={pre.mine.dueAt} fromAt={pre.mine.payFrom}
            badge="Accepted off the waitlist"
            title={<>The seller accepted you for exactly {acceptedUnits === 1 ? '1 spot' : `${acceptedUnits} spots`}</>}>
            <p>
              {pre.mine.dueAt
                ? <>Pay by <b>{formatDateTime(pre.mine.dueAt)}</b>, or {acceptedUnits === 1 ? 'it goes' : 'they go'} to the next buyer.</>
                : 'Pay now to keep it.'}
            </p>
            {pre.mine.unitsWas != null && pre.mine.unitsWas !== acceptedUnits && (
              <p className="faint">
                The seller changed your spots from {pre.mine.unitsWas} to {acceptedUnits}
                {pre.mine.requestedUnits && pre.mine.requestedUnits !== pre.mine.unitsWas ? ` - you asked for ${pre.mine.requestedUnits}` : ''}.
                They can change it until you pay.
              </p>
            )}
          </PayCard>
        </div>
      )}
      {/* Nobody can buy right now, but the items in the photo can still be looked at. */}
      {byPiece && photos[0] && !data.isOwn && (!buyable || shut) && (
        <button type="button" className="btn btn--ghost buybox__see" onClick={openBoard}>
          <Svg name="tag" size={15} /> See the items
        </button>
      )}
      {shut && !isExpired(listing) && listing.status !== 'archived' && (
        <p id="buybox-shut" className={`buybox__shut buybox__shut--${shut.state}`}>
          {shutMessage(shut)}
        </p>
      )}
      {reserved && buyable && (
        <p className="notice notice--warn buybox__dibs" role="status">
          ⏳ <b>Reserved.</b> A buyer says they have paid and the shop is checking it. If the payment does not arrive,
          it comes back on sale - join the line below and you hear first.
        </p>
      )}
      {/* The shop's own view: buyers see Buy now greyed out until the money has somewhere to go. */}
      {data.isOwn && seller?.takesPayment === false && (
        <p className="notice notice--warn" role="status">
          <b>Buyers cannot buy this yet.</b> Add your payment details (UPI id, QR code or bank account) and Buy now turns on.{' '}
          <Link to="/shop?tab=storefront&focus=paid">Add payment details</Link>
        </p>
      )}
      {data.firstDibs?.open && !data.isOwn && (
        <p className={`notice ${data.firstDibs.mine ? 'notice--ok' : 'notice--warn'} buybox__dibs`}>
          {data.firstDibs.line
            ? data.firstDibs.mine
              ? <>🎟️ <b>Your turn.</b> You were first in line, so it is yours to buy until <b>{formatDateTime(data.firstDibs.until)}</b>.</>
              : <>🎟️ Back on sale. The first person in line has first pick until <b>{formatDateTime(data.firstDibs.until)}</b>; if they pass, anybody can buy.</>
            : data.firstDibs.mine
              ? <>🗳️ You voted for this, so it is yours first until <b>{formatDateTime(data.firstDibs.until)}</b>.</>
              : <>🗳️ Stocked from a poll: the people who voted get first dibs until <b>{formatDateTime(data.firstDibs.until)}</b>. Then anybody can buy.</>}
        </p>
      )}
      {/* Somebody is paying the seller for the last of it right now. It stays
          on show; nobody else can start paying until they finish or run out of time. */}
      {heldByOther && data.stockHold && (
        <p className="notice notice--warn buybox__dibs">
          🛒 <b>Someone is buying this right now.</b> If they don't finish paying, it comes back on sale
          at <b>{new Date(data.stockHold.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</b>.
        </p>
      )}
      {data.stockHold?.mine && !data.isOwn && (
        <p className="notice notice--ok buybox__dibs">
          ⏳ Set aside for you until <b>{new Date(data.stockHold.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</b>.
          Finish paying from your cart.
        </p>
      )}
      {/* Sold out, or held by somebody else: be told the moment it is back, instead of checking. */}
      {!data.isOwn && !barred.has('buy') && (listing.status === 'sold_out' || heldByOther) && !isExpired(listing) && (
        <RestockButton listingId={listing.id} initial={data.restockAlert ?? { on: false, count: 0 }} lock={lock}
          held={heldByOther || reserved} />
      )}
      {/* A question, a bargain, "is it still there" - asked with the item
          attached, so the shop knows exactly which one. */}
      {!data.isOwn && seller?.username && !barred.has('message') && (
        <div className="lp__talk">
          <Link to={`/messages/${encodeURIComponent(seller.username)}?about=${encodeURIComponent(listing.id)}`}
            className={`buybox__ask${lock}`} onClick={gate(() => undefined, 'Sign in to message the shop.')}>
            <Icon name="message" size={15} /> Ask a question
          </Link>
          {buyable && !listing.preOrder && !listing.privateFor && (
            <button type="button" className={`buybox__ask lp__offer${lock}`}
              onClick={gate(() => setOffering(true), 'Sign in to make an offer.')}>
              <Svg name="coin" size={15} /> Make an offer
            </button>
          )}
        </div>
      )}
      {offering && seller?.username && (
        <OfferDialog priceMinor={listing.priceMinor} currency={listing.currency} shop={seller.storefrontName}
          onClose={() => setOffering(false)}
          onSend={(offerMinor) => navigate(`/messages/${encodeURIComponent(seller.username!)}?about=${encodeURIComponent(listing.id)}&offer=${offerMinor}`)} />
      )}
      {/* Buyer's words, for a buyer: not on the seller's own item, nor on one
          that can no longer be bought. */}
      {bookingsClosed && (
        <p className="buybox__note faint">Bookings for this pre-order have closed.</p>
      )}
      {!data.isOwn && !isExpired(listing) && !waitlistMode && !bookingsClosed && (
        <p className="buybox__fine">
          {!user ? '🔒 Sign in to buy or save. ' : ''}Nothing is charged yet — you choose how to pay on the next screen. Once placed, only the seller can cancel an order.
          {' '}Save it and you are told if the price drops.
        </p>
      )}
      {!data.isOwn && buyable && !shut && <ProtectedNote />}
      {data.affiliate?.referredBy && !data.isOwn && <ReferredBy party={data.affiliate.referredBy}
        offLabel={linkOff > 0 ? formatMoney(linkOff, listing.currency) : null} />}
    </div>
  );

  return (
    <main className="page lp">
      {/* Back to where they were - filters, search and scroll - when they came
          from inside the app; a link opened cold goes to the catalogue. */}
      <BackLink to="/">{listing.category || 'Item'}</BackLink>
      {confirmDialog}

      <div className="detail">
        <div>
          <Gallery photos={photos} title={listing.title} listingId={listing.id}
            overlay={data.isOwn ? null : (
              <button type="button" className={`qheart${liked ? ' is-on' : ''}${lock}`} onClick={gate(() => {
                setHeartPop({ id: Date.now(), gain: !liked });
                void toggleLike();
              }, 'Sign in to save items.')} aria-label={liked ? 'Remove from your saves' : 'Save'} aria-pressed={liked}>
                <PixelHeart full={liked} />
                {heartPop && <HeartPop key={heartPop.id} gain={heartPop.gain} />}
              </button>
            )}
            fallback={<Thumb seed={listing.id} label={listing.title} className="thumb gallery__fallback" />}>
            {/* Condition and original-or-copy are in the facts right under the photo, so not on it too. */}
            <span className="gallery__badges">
              {rarity.tier && <RarityRibbon tier={rarity.tier} />}
              {isTakingBookings(listing.preOrder) && <span className="badge badge--accent">Pre-order</span>}
              {byPiece && <span className="badge badge--accent">{piecesCount(pieces)} · priced separately</span>}
              {listing.bundle && listing.bundleCount && <span className="badge badge--accent">Lot of {listing.bundleCount.declared}</span>}
            </span>
          </Gallery>
          {/* Several things in one photo, each with its price: picked from the
              photo itself, in a popup that Pick & buy opens - or, for the shop,
              See the listings. The X closes it. */}
          {byPiece && photos[0] && boardOpen && (
            <Modal title={data.isOwn ? 'Your listings in this photo' : 'Pick from the photo'} layout="panel" onClose={() => setBoardOpen(false)}>
              <PieceBoard src={photos[0]} pieces={pieces} title={listing.title} bare
                disabled={data.isOwn || !buyable || busy || Boolean(shut)} describe={describePiece}
                shippingMinor={listing.shippingMinor} offers={listing.offers}
                onBuy={(ids) => gate(() => void buyPieces(ids, 'checkout'), 'Sign in to buy these.')()}
                onCart={(ids) => gate(() => void buyPieces(ids, 'cart'), 'Sign in to add these to your cart.')()} />
            </Modal>
          )}

          <div className="detail__section rise" style={{ marginTop: 18, ['--i' as string]: 1 }}>
            <h1 className="lp__title">{listing.title}</h1>
            {/* How many have looked, and how it is landing with them. */}
            <ListingBuzz listing={listing} comments={comments.length} wanting={data.restockAlert?.count ?? 0} reviews={dnaReviews}
              reactions={comments.reduce<Partial<Record<ReactionKind, number>>>((sum, post) => {
                for (const [kind, n] of Object.entries(post.reactionCounts)) sum[kind as ReactionKind] = (sum[kind as ReactionKind] ?? 0) + (n ?? 0);
                return sum;
              }, {})} />
            {/* The facts a buyer checks before reading a word of the
                description: what it is, what shape it is in, whether it is
                the real thing, and the size. */}
            {/* Older listings have only a condition grade ("MISB") and no
                category details; the grade is still a fact worth showing. */}
            {(facts.condition || facts.details.length > 0 || facts.authenticity) && (
              <dl className="specs">
                {facts.condition && (
                  <div className="specs__row">
                    <dt>Condition</dt>
                    <dd>{CONDITION_BUCKETS[facts.condition as keyof typeof CONDITION_BUCKETS]?.label ?? facts.condition}</dd>
                  </div>
                )}
                {facts.authenticity && (
                  <div className="specs__row">
                    <dt>Original or copy</dt>
                    <dd>
                      <span className={`badge ${facts.authenticity.genuine ? 'badge--ok' : 'badge--warn'}`}>
                        {facts.authenticity.label}
                      </span>
                    </dd>
                  </div>
                )}
                {facts.details.map((detail) => (
                  <div key={detail.label} className="specs__row">
                    <dt>{detail.label}</dt>
                    <dd>{detail.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {dealEdited && (
              <p className="notice notice--warn" role="status">
                <b>✏️ The shop just edited this deal.</b> This is the new one, and its timer has started again.
              </p>
            )}
            {listing.privateFor && (
              <div className="lp__private">
                <span className="lp__privateicon" aria-hidden="true">🤝</span>
                <span>
                  <b>Private deal{user?.id === listing.privateFor ? ' - made just for you' : ''}</b>
                  <small>
                    {user?.id === listing.privateFor
                      ? 'Only you can see or buy this, at this price, until the clock runs out. It cannot be shared.'
                      : 'Only your buyer can see this. It is never in your shop, the feed or anyone\'s share links.'}
                  </small>
                </span>
              </div>
            )}
            <Urgency listing={listing} />
            {buyBox}
            {/* The group pre-order, right under the buy box and its "Ask a question". */}
            {data.preOrder && (
              <PreOrderPanel
                listingId={listing.id}
                roster={data.preOrder}
                estimatedDispatchAt={data.estimatedDispatchAt}
                eta={etaLabel(listing.deliveryEta)}
                canJoin={!data.isOwn}
                shut={shut ? shutMessage(shut) : null}
                canRun={data.isOwn}
                title={listing.title}
                shopHandle={seller?.username ?? null}
                onChange={(roster) => setData((prev) => (prev ? { ...prev, preOrder: roster, listing: withView(prev.listing, roster) } : prev))}
              />
            )}
            {/* A price made for one buyer is not a price to pass round. */}
            {/* With a commission on, the affiliate card is the share block; two would say the same thing twice. */}
            {!listing.privateFor && !data.affiliate && <ListingShare spec={shareSpec} onOpen={() => shareSheet.open(shareSpec)} />}
            {data.affiliate && !listing.privateFor && (
              <AffiliateCard listingId={listing.id} amountMinor={data.affiliate.amountMinor} offMinor={data.affiliate.buyerOffMinor}
                canShare={data.affiliate.canShare} currency={listing.currency} isOwn={data.isOwn}
                onShare={() => shareSheet.open(shareSpec)} />
            )}
            {shareSheet.sheet}
            {/* A Spread the word: the shop starts one about this item; a visitor joins the one running. */}
            {!listing.privateFor && listing.status === 'active' && (data.isOwn ? (
              <SpreadNudge compact storeId={listing.sellerId} storeName={seller?.storefrontName ?? 'your shop'}
                about={{ kind: 'listing', listingId: listing.id, title: listing.title }} />
            ) : <ShopDriveBanner shopId={listing.sellerId} isMe={false} />)}
            {live && (
              <SuccessMoment title={live.first ? 'Your first item is live!' : "It's live!"} confetti={live.first}
                detail={listing.title}
                body={listing.privateFor ? 'Only your buyer can see it. They have been sent the link.'
                  : 'Buyers can find it now. Share it yourself - or Spread the word, and pay your buyers store credit for every new buyer they bring.'}
                primary={listing.privateFor ? undefined : { label: 'Share it', onClick: () => shareSheet.open(shareSpec) }}
                secondary={listing.privateFor ? undefined : { label: '📣 Spread the word', onClick: () => setSpreading(true) }}
                extra={listing.privateFor ? undefined : <Suspense fallback={null}><DnaCheckFlow listingId={listing.id} title={listing.title} compact
                  onEdit={() => { setLive(null); setEditing(true); }} /></Suspense>}
                onClose={() => setLive(null)} />
            )}
            {spreading && (
              <SpreadStudio storeId={listing.sellerId} storeName={seller?.storefrontName ?? 'your shop'}
                about={{ kind: 'listing', listingId: listing.id, title: listing.title }}
                onClose={() => setSpreading(false)}
                onPosted={(href) => { setSpreading(false); navigate(href); }} />
            )}
            <DetailBlocks listing={listing} />
            {/* Its Product DNA: every shop with this product, its prices, demand and owners' reviews. */}
            {below && !listing.privateFor && <ListingDna listingId={listing.id} onFound={(dna) => {
              setDnaId(dna?.id ?? null);
              setDnaReviews(dna ? { average: dna.rating, count: dna.ratings } : null);
            }} />}
            {/* The shop's own check, once the "It's live!" moment is gone - or opened from a notification. */}
            {data.isOwn && !listing.privateFor && !live && (
              <div ref={checkRef}><Suspense fallback={null}><DnaCheckFlow listingId={listing.id} title={listing.title}
                onEdit={() => setEditing(true)} /></Suspense></div>
            )}
            {/* A loose figure is where a restorer or a painter earns their keep: the studios that do it. */}
            {listing.condition === 'LOOSE' && !listing.privateFor && (
              <div style={{ marginTop: 14 }}>
                <ServiceNudge kind="artist" lead="Loose? Have it restored or repainted" />
              </div>
            )}
            <div className="lp__about">
              <span className="dtile__label">About this item · listed {timeAgo(listing.createdAt)}</span>
              <p>{listing.description}</p>
              {/* Each tag is a search: tapping one shows everything else tagged
                  the same. Inside the card, so they get its padding below too. */}
              {listing.tags.length > 0 && (
                <div className="hashtags">
                  {listing.tags.map((tag, n) => (
                    <Link key={tag} to={`/?q=${encodeURIComponent(tag)}`} className="hashtag" style={{ ['--i' as string]: n }}>
                      <span className="hashtag__hash">#</span>{tag}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>

          {below && <ListingPosts listingId={listing.id} preOrder={Boolean(listing.preOrder)} sellerId={listing.sellerId} posts={comments}
            barred={barred.has('comment')} shopName={seller?.storefrontName} dnaId={listing.privateFor ? null : dnaId}
            onChange={(posts) => setData((prev) => (prev ? { ...prev, comments: posts } : prev))} />}
        </div>

        {/* ── Purchase rail ── */}
        <aside className="stack lp__rail">
          <CreditChip storeId={seller?.id} />
          {seller && (
            <div className={`lp__seller sellercard storefront__cover--${brandHueFor(seller.username ?? seller.storefrontName)} rise`}
              style={{ ['--i' as string]: 2 }}>
              {/* The shop's own cover runs from the top of the card down to the
                  bottom edge of its photo, under the same awning its shop page
                  hangs out, so a seller looks like themselves everywhere. */}
              <div className={`sellercard__hero${seller.coverUrl ? ' has-cover' : ''}`}
                style={seller.coverUrl ? { ['--cover' as string]: `url("${seller.coverUrl.replace(/"/g, '%22')}")` } : undefined}>
              <div className="sellercard__awning"><Canopy stripes={10} /></div>
              <div className="sellercard__sign">
                <span className="sellercard__avatar">
                  {seller.photoUrl ? <img loading="lazy" decoding="async" src={seller.photoUrl} alt="" /> : <Avatar name={seller.storefrontName} size={64} />}
                </span>
                <div className="sellercard__who">
                  <span className="dtile__label">Posted by</span>
                  {/* The shop's name is its address: tapping it opens its page. */}
                  <span className="sellercard__nameline">
                    <PersonLink party={{ name: seller.storefrontName, handle: seller.username, level: seller.level }} className="sellercard__name"
                      levelFrom={3} shopMark={false}
                      after={<><SellerTick tier={seller.tier} size={18} />{seller.pro && <ProBadge size="md" />}</>} />
                  </span>
                  <span className="sellercard__where"><Svg name="pin" size={13} /> {seller.dispatchRegion ?? 'Location not set'}</span>
                </div>
              </div>
              </div>

              {/* Follow and Message first: what a buyer came to the card to do. */}
              {!data.isOwn && (
                <div className="sellercard__acts">
                  <button className={`btn btn--sm ${data.following ? 'btn--ghost' : ''}${lock}`}
                    onClick={gate(() => toggleFollow(), 'Sign in to follow shops.')} disabled={busy}>
                    {data.following ? <><Icon name="check" size={14} /> Following</> : <>{lockMark}Follow</>}
                  </button>
                  {/* A question about an item is asked of the shop, not of whoever
                      happens to own it — so the message goes to the shop's handle. */}
                  {seller.username && (
                    <Link to={`/messages/${encodeURIComponent(seller.username)}?about=${encodeURIComponent(listing.id)}`} className={`btn btn--ghost btn--sm${lock}`}
                      onClick={gate(() => undefined, 'Sign in to message the shop.')}>
                      {lockMark ?? <Icon name="message" size={14} />} Message
                    </Link>
                  )}
                </div>
              )}
              <dl className="sellercard__stats">
                {/* A score with no completed order behind it is the formula's
                    starting point, not anything buyers said: say so instead. */}
                {seller.rated === false || !seller.trustScore ? (
                  <div className="sellercard__stat">
                    <dt><Svg name="star" size={13} /> Trust</dt>
                    <dd>New</dd>
                    <dd className="sellercard__note">Brand-new shop · first reviews on the way</dd>
                  </div>
                ) : (
                  <div className={`sellercard__stat sellercard__stat--${seller.trustScore >= 80 ? 'ok' : seller.trustScore >= 50 ? 'warn' : 'low'}`}>
                    <dt><Svg name="star" size={13} /> Trust</dt>
                    <dd>{seller.trustScore}<small>/100</small></dd>
                    <dd className="sellercard__note">From buyer reviews</dd>
                  </div>
                )}
                <div className="sellercard__stat">
                  <dt><Svg name="users" size={13} /> Followers</dt>
                  <dd>{seller.followerCount}</dd>
                  <dd className="sellercard__note">Get their new drops</dd>
                </div>
                {/* How many a shop has sold is never shown: how fast it answers is.
                    A stat with nothing behind it yet is left out rather than shown
                    as "New" or a dash: a row of blanks reads as a shop with nothing to show. */}
                {seller.confirmHours != null && (
                  <div className={`sellercard__stat${seller.confirmHours <= 12 ? ' sellercard__stat--ok' : seller.confirmHours <= 48 ? ' sellercard__stat--warn' : ' sellercard__stat--low'}`}>
                    <dt><Svg name="bolt" size={13} /> Confirms in</dt>
                    <dd>{confirmLabel(seller.confirmHours)}</dd>
                    <dd className="sellercard__note">Typical time to accept an order or payment</dd>
                  </div>
                )}
                {seller.onTimeDispatchRate != null && (
                  <div className={`sellercard__stat${seller.onTimeDispatchRate >= 0.9 ? ' sellercard__stat--ok' : seller.onTimeDispatchRate >= 0.7 ? ' sellercard__stat--warn' : ' sellercard__stat--low'}`}>
                    <dt><Svg name="clock" size={13} /> On time</dt>
                    <dd>{Math.round(seller.onTimeDispatchRate * 100)}<small>%</small></dd>
                    <dd className="sellercard__note">Arrived within the promised days</dd>
                  </div>
                )}
                {seller.repeatCustomerRate != null && (
                  <div className="sellercard__stat">
                    <dt><Svg name="reply" size={13} /> Repeat buyers</dt>
                    <dd>{Math.round(seller.repeatCustomerRate * 100)}<small>%</small></dd>
                    <dd className="sellercard__note">Bought here again</dd>
                  </div>
                )}
                {/* Always there, so the card never runs short: what has been checked about this shop. */}
                <div className={`sellercard__stat${seller.tier === 'unverified' ? '' : ' sellercard__stat--ok'}`}>
                  <dt><Svg name="shield" size={13} /> Verification</dt>
                  <dd>{seller.tier === 'pro' ? 'Business' : seller.tier === 'verified' ? 'Verified' : 'Not yet'}</dd>
                  <dd className="sellercard__note">{TIER_NOTES[seller.tier] ?? 'Verification level'}</dd>
                </div>
                <div className="sellercard__stat">
                  <dt><Svg name="calendar" size={13} /> Here since</dt>
                  <dd>{new Date(seller.memberSince).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</dd>
                  <dd className="sellercard__note">On Figmark</dd>
                </div>
              </dl>
              {(seller.confirmHours == null || seller.onTimeDispatchRate == null) && (
                <p className="sellercard__pending">Reply speed and on-time delivery show here once the shop has enough orders.</p>
              )}

            </div>
          )}
        </aside>
      </div>
      {below && <SimilarItems listingId={listing.id} />}
      {/* The price and Buy, kept in reach once the buy box has scrolled away.
          Sold piece by piece, Pick & buy floats from the start, until the photo
          to pick from is open: its own bar takes over from there. */}
      {buyable && !shut && !bookingsClosed && (byPiece || boxGone) && createPortal(
        <div className="buybar" role="region" aria-label="Buy this item">
          <span className="buybar__what">
            <span className="buybar__title">{listing.title}</span>
            <b className="buybar__price">{byPiece && <small className="buybox__from">from </small>}{formatMoney(linkOff > 0 ? Math.max(100, listing.priceMinor - linkOff) : listing.priceMinor, listing.currency)}</b>
          </span>
          {!byPiece && !waitlistMode && (
            <button type="button" className={`btn btn--ghost buybar__cart${lock}`} aria-label="Add to cart"
              onClick={gate(() => addToCart(), 'Sign in to add it to your cart.')} disabled={busy || !inStock}>
              <Svg name="cart" size={17} />
            </button>
          )}
          {waitlistMode ? (
            <button type="button" className={`btn buybar__buy${onWaitlist ? ' btn--ghost' : ''}${lock}`}
              onClick={gate(() => toggleWaitlist(), 'Sign in to join the waitlist.')} disabled={busy}>
              {waitlistLabel}
            </button>
          ) : (
            <button type="button" className={`btn buybar__buy${lock}`} onClick={byPiece ? openBoard : gate(() => buy(), 'Sign in to buy this item.')}
              disabled={busy || !inStock}>
              {inStock ? (listing.preOrder ? (pre?.mine?.accepted ? 'Buy your spot' : 'Buy a spot') : byPiece ? 'Pick & buy' : 'Buy now') : reserved ? 'Reserved' : 'Sold out'}
            </button>
          )}
        </div>,
        document.body,
      )}
      {editing && (
        <Suspense fallback={null}><EditListingDialog listing={listing} onClose={() => setEditing(false)}
          onSaved={(saved) => {
            setEditing(false);
            if (!saved) navigate('/shop');
            else setData((prev) => (prev ? { ...prev, listing: { ...prev.listing, ...saved } } : prev));
          }} /></Suspense>
      )}
      {costing && data.isOwn && (
        <Suspense fallback={null}><ItemCostDialog listingId={listing.id} title={listing.title} priceMinor={listing.priceMinor} sheet={listing.costSheet}
          shop={listing.sellerId} onClose={() => setCosting(false)}
          onSaved={(sheet) => {
            setCosting(false);
            setData((prev) => (prev ? { ...prev, listing: { ...prev.listing, costSheet: sheet } } : prev));
            toast(sheet ? 'Costs saved. Every order of this item counts them.' : 'Costs removed.', 'ok');
          }} /></Suspense>
      )}
    </main>
  );
}

/**
 * Demand pooling, as the buyer sees it - and as a group rather than a bar.
 *
 * Says nothing about shipment lots: which consignment this rides in, who
 * else is in it and where it currently sits are the seller's business. What a
 * buyer needs is how close this is to going ahead, how many are waiting, when
 * booking closes, and roughly when it ships. Buying and joining the waitlist
 * are done from the buy box above it.
 */
function PreOrderPanel({
  listingId,
  roster,
  estimatedDispatchAt,
  eta = null,
  canJoin,
  canRun,
  onChange,
  shut = null,
  title = '',
  shopHandle = null,
}: {
  listingId: string;
  roster: PreOrderRoster;
  estimatedDispatchAt: string | null;
  /** The item's own delivery time, "45–50 days", said beside the release. */
  eta?: string | null;
  canJoin: boolean;
  /** The reader runs this campaign: the seller, or a manager of their store. */
  canRun: boolean;
  onChange: (roster: PreOrderRoster) => void;
  /** Why nobody can book right now: the shop is paused or closed. */
  shut?: string | null;
  /** The item's name, for messages to people on the waitlist. */
  title?: string;
  /** The shop's handle, to message them as the shop. */
  shopHandle?: string | null;
}) {
  const view = roster.preOrder;
  const mine = roster.mine;
  const open = view.state === 'open' || view.state === 'nearly';
  const ahead = view.state === 'called' || view.state === 'going';
  const waitlistOn = view.whenFull === 'waitlist';

  const BADGE: Record<PreOrderRoster['preOrder']['state'], { tone: string; label: string }> = {
    open: { tone: 'warn', label: 'Booking open' },
    nearly: { tone: 'warn', label: 'Nearly there' },
    called: { tone: 'ok', label: 'Going ahead' },
    going: { tone: 'ok', label: 'Going ahead' },
    deciding: { tone: 'warn', label: 'Seller deciding' },
    closed: { tone: 'danger', label: view.committed >= view.fillThreshold ? 'Called off' : 'Closed' },
  };
  const badge = BADGE[view.state];

  return (
    <section className="pocard rise" style={{ ['--i' as string]: 2 }}>
      <div className="pocard__head">
        <FillRing done={view.committed} of={view.fillThreshold} />
        <div className="pocard__what">
          <span className="pocard__eyebrow"><Svg name="users" size={13} /> Group pre-order</span>
          <b className="pocard__title">{view.committed} of {view.fillThreshold} booked</b>
          {/* The waitlist, right under the booked number it feeds. */}
          <span className="pocard__chips">
            {waitlistOn && view.state !== 'closed' && (
              <span className="pocard__wait"><Svg name="clock" size={12} /> {view.waitlistCount} on the waitlist</span>
            )}
            {(view.state === 'open' || view.state === 'nearly') && view.committed < view.fillThreshold && (
              <span className="pocard__togo">{view.fillThreshold - view.committed} more to go</span>
            )}
          </span>
        </div>
        <span className={`badge badge--${badge.tone}`}>{badge.label}</span>
      </div>

      <div className="fillblock">
        <FillMeter view={view} />
        <FillKey view={view} />
      </div>

      {view.state !== 'closed' && releaseLine(view) && (
        <p className="pocard__info">
          <span className="pocard__infoicon"><Svg name="calendar" size={15} /></span>
          <span>
            {releaseLine(view, eta)}.
            {view.released ? '' : <small> The release month is tentative: the seller will tell you if it moves.</small>}
          </span>
        </p>
      )}

      <p className="pocard__note">
        {view.state === 'closed' ? (
          <>
            {view.committed >= view.fillThreshold
              ? 'The seller called it off, so no order was placed.'
              : `It closed ${view.fillThreshold - view.committed} short, so the seller placed no order.`}{' '}
            Bookings are refunded in full.
          </>
        ) : view.state === 'deciding' ? (
          <>
            It came up {view.toGo} short at {view.committed} of {view.fillThreshold}. The seller is deciding whether to
            go ahead{view.decisionDueAt && ` by ${formatDate(view.decisionDueAt)}`}; nothing more is charged meanwhile.
            If they do not decide, it is cancelled and refunded.
          </>
        ) : ahead ? (
          <>
            {view.proceededShort
              ? `The seller is going ahead with the ${view.committed} booked.`
              : `It reached ${view.fillThreshold}, so the seller is placing the order.`}
            {estimatedDispatchAt && ` Ships around ${formatDate(estimatedDispatchAt)}.`}
            {waitlistOn && Date.parse(view.cutoffAt) > Date.now() && ' New buyers join the waitlist, and the seller accepts or rejects each one.'}
            {view.whenFull === 'close' && ' The seller is not taking more.'}
          </>
        ) : (
          <>
            The seller orders it once {view.fillThreshold} spots are booked. A spot counts as booked once the
            seller has your payment; if it does not fill, you are refunded in full.{view.whenShort === 'proceed' && ' If it is short at the close, the seller goes ahead anyway.'}
            {waitlistOn && ' Once every spot is booked, newcomers join a waitlist.'}
            {view.whenFull === 'close' && ' Once every spot is booked, it stops taking anyone.'}
          </>
        )}
      </p>

      {mine && mine.booked > 0 && (
        <p className="notice notice--ok">
          You have booked {mine.booked} spot{mine.booked === 1 ? '' : 's'}.
        </p>
      )}
      {mine && mine.awaitingPayment > 0 && (
        <p className="notice notice--warn">
          {mine.awaitingPayment} spot{mine.awaitingPayment === 1 ? ' is' : 's are'} waiting on payment. A spot counts
          as booked once the seller has received your payment.
        </p>
      )}
      {mine?.accepted && (
        <div className="pocard__urgent">
          <PayCard dueAt={mine.dueAt} fromAt={mine.payFrom} size="sm"
            title={<>The seller accepted you - pay{mine.dueAt ? ` by ${formatDateTime(mine.dueAt)}` : ' now'}</>}>
            <p>
              {(mine.acceptedUnits ?? 1) === 1 ? 'Your spot is' : `Your ${mine.acceptedUnits} spots are`} held, not booked: it counts once the seller has
              your payment. If you do not pay in time, it goes to the next buyer on the waitlist.
            </p>
          </PayCard>
        </div>
      )}
      {mine?.waitlisted && (
        <p className="notice notice--info">
          You are #{mine.waitlisted} on the waitlist{(mine.waitingUnits ?? 0) > 1 ? ` for ${mine.waitingUnits} spots` : ''}. The seller accepts in order - you are told when you move up.
          {mine.unitsWas != null && mine.unitsWas !== mine.waitingUnits && ` The seller changed your request from ${mine.unitsWas} to ${mine.waitingUnits} spot${mine.waitingUnits === 1 ? '' : 's'}.`}
        </p>
      )}

      {canRun && view.state !== 'closed' && (
        <PreOrderControls listingId={listingId} view={view} waitlist={roster.waitlist ?? []} seller={roster.seller ?? null} onChange={onChange}
          message={{ item: title || 'this pre-order', as: shopHandle }} />
      )}
      {/* Closed, or past its cutoff with nothing left to decide: a new run, on this same listing. */}
      {canRun && (view.state === 'closed' || (Date.parse(view.cutoffAt) <= Date.now() && view.state !== 'deciding')) && (
        <ReopenBookings listingId={listingId} onChange={onChange} />
      )}

      {canJoin && shut && (open || ahead) && <p className="notice notice--warn">{shut}</p>}
    </section>
  );
}

/**
 * Bookings again, for the seller, once they closed: a fresh run on this same
 * listing - never a copy of it. The count starts at nothing; the last run's
 * orders carry on as they were, shipped or refunded.
 */
function ReopenBookings({ listingId, onChange }: { listingId: string; onChange: (roster: PreOrderRoster) => void }) {
  const [days, setDays] = useState('14');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function reopen() {
    if (!(Number(days) >= 1)) { setProblem('Say how many days bookings stay open - 1 or more.'); return; }
    setBusy(true);
    setProblem(null);
    try {
      onChange(await api.decidePreOrder(listingId, { action: 'reopen', cutoffAt: isoInDays(days) }));
    } catch (err) {
      setProblem(err instanceof ApiRequestError ? err.message : 'Could not reopen it.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="pocard__run stack" style={{ gap: 8 }}>
      <b className="pocard__eyebrow"><Svg name="users" size={13} /> Your pre-order · only you see this</b>
      <span>Bookings have closed. Reopen them for a fresh run on this same listing: the count starts again from 0, and orders from the last run carry on as they were.</span>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <label className="row" style={{ gap: 6 }}>
          <span>Close in</span>
          <input type="number" inputMode="decimal" min="1" max="365" value={days} aria-label="Bookings close in days"
            onChange={(e) => setDays(e.target.value)} style={{ width: 64 }} />
          <span>days</span>
        </label>
        <button className="btn" onClick={() => void reopen()} disabled={busy}>Reopen bookings</button>
      </div>
      {problem && <p className="notice notice--error">{problem}</p>}
    </div>
  );
}

/**
 * Running a pre-order, for the seller: its terms, its rules, and the calls
 * only they can make - go ahead with fewer, give it more time, call it off, and
 * who gets in after it filled.
 *
 * Every one of these is told to the people in it by the server, so nothing
 * here has to say "remember to let your buyers know".
 */
function PreOrderControls({ listingId, view, waitlist, seller, onChange, message }: {
  listingId: string;
  /** The item's name and the shop's handle, for messages to people on the waitlist. */
  message: { item: string; as: string | null };
  seller: PreOrderRoster['seller'];
  view: PreOrderRoster['preOrder'];
  /** Everybody waiting, oldest first, to accept or reject one at a time. */
  waitlist: WaitlistEntry[];
  onChange: (roster: PreOrderRoster) => void;
}) {
  const ahead = view.state === 'called' || view.state === 'going';
  // Going ahead with fewer than the number can still be given more time to fill.
  const settled = ahead && !(view.proceededShort && view.committed < view.fillThreshold);
  const [editing, setEditing] = useState(false);
  const [threshold, setThreshold] = useState(String(view.fillThreshold));
  const [days, setDays] = useState(String(Math.max(1, daysUntil(view.cutoffAt))));
  const [whenShort, setWhenShort] = useState(view.whenShort);
  const [whenFull, setWhenFull] = useState(view.whenFull);
  const [allowMultiple, setAllowMultiple] = useState(view.allowMultiple);
  const [release, setRelease] = useState(monthOf(view.releaseAt));
  const [released, setReleased] = useState(view.released);
  const [waitlistPayHours, setWaitlistPayHours] = useState(view.waitlistPayHours);
  const [slipRefund, setSlipRefund] = useState(view.slipRefund);
  const [callingOff, setCallingOff] = useState(false);
  const [offReason, setOffReason] = useState('');
  const [extendDays, setExtendDays] = useState('7');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();

  async function run(work: () => Promise<PreOrderRoster>) {
    setBusy(true);
    setProblem(null);
    try {
      onChange(await work());
      setEditing(false);
    } catch (err) {
      setProblem(err instanceof ApiRequestError ? err.message : 'Could not do that.');
    } finally {
      setBusy(false);
    }
  }

  const releaseWas = monthOf(view.releaseAt);
  const save = () => run(() => api.editPreOrder(listingId, {
    whenShort,
    whenFull,
    ...(allowMultiple !== view.allowMultiple ? { allowMultiple } : {}),
    ...(waitlistPayHours !== view.waitlistPayHours ? { waitlistPayHours } : {}),
    ...(slipRefund !== view.slipRefund ? { slipRefund } : {}),
    // Release and delivery can move at any time: launches slip.
    ...(released !== view.released ? { released } : {}),
    ...(!released && release !== releaseWas ? { releaseAt: release ? monthIso(release) : null } : {}),
    // The number and the date are settled once it is going ahead.
    ...(settled ? {} : {
      ...(Number(threshold) !== view.fillThreshold ? { fillThreshold: Number(threshold) } : {}),
      ...(Number(days) !== Math.max(1, daysUntil(view.cutoffAt)) ? { cutoffAt: isoInDays(days) } : {}),
    }),
  }));
  const cancel = () => { setOffReason(''); setCallingOff(true); };
  const callOff = () => run(async () => {
    const next = await api.decidePreOrder(listingId, { action: 'cancel', reason: offReason.trim() || undefined });
    setCallingOff(false);
    return next;
  });
  // A whole waitlist at once: accept everybody waiting, or turn everybody away.
  const waitingCount = waitlist.filter((entry) => !entry.acceptedAt).length;
  const allAtOnce = async (action: 'admit' | 'dismiss') => {
    const sure = await confirm({
      title: action === 'admit' ? `Accept all ${waitingCount} waiting?` : `Reject all ${waitingCount} waiting?`,
      body: action === 'admit'
        ? `Each is asked to pay by ${waitlistPayLabel(view.waitlistPayHours).toLowerCase()}. Unpaid spots go back on their own.`
        : 'Each is told the spots are taken this round. Nothing was charged.',
      action: action === 'admit' ? 'Accept all' : 'Reject all',
      danger: action === 'dismiss',
    });
    if (sure) void run(() => api.decidePreOrder(listingId, { action }));
  };
  const proceed = () => run(() => api.decidePreOrder(listingId, { action: 'proceed' }));
  const extend = () => run(() => api.decidePreOrder(listingId, { action: 'extend', cutoffAt: isoInDays(extendDays) }));

  return (
    <div className="pocard__run stack" style={{ gap: 10 }}>
      {dialog}
      <b className="pocard__eyebrow"><Svg name="users" size={13} /> Your pre-order · only you see this</b>

      {seller && seller.claimedUnits > 0 && (
        <p className="notice notice--warn" style={{ margin: 0 }}>
          💸 <b>{seller.claimedUnits} spot{seller.claimedUnits === 1 ? '' : 's'}: the buyer says they paid.</b> They count once you confirm the money arrived.{' '}
          <Link to="/shop?tab=payments">Check under Orders →</Link>
        </p>
      )}
      {view.awaitingCount > 0 && seller && view.awaitingCount > seller.claimedUnits && (
        <p className="faint" style={{ margin: 0 }}>⏳ {view.awaitingCount - seller.claimedUnits} more spot{view.awaitingCount - seller.claimedUnits === 1 ? '' : 's'} ordered and not paid yet - they hold their spots meanwhile.</p>
      )}

      {callingOff && (
        <Modal title="Call off this pre-order?" onClose={() => setCallingOff(false)}>
          <div className="stack">
            <p style={{ margin: 0 }}>
              {seller && seller.refundMinor > 0
                ? <>You will owe <b>{formatMoney(seller.refundMinor, 'INR')}</b> back to <b>{seller.refundBuyers} buyer{seller.refundBuyers === 1 ? '' : 's'}</b>. It goes on your Refunds list.</>
                : 'Nobody has paid yet, so there is nothing to refund.'}
              {seller && seller.claimedUnits > 0 && <> {seller.claimedUnits} more say they paid - if you confirm those, they are added to the refunds.</>}
            </p>
            <label className="field">
              <span>Why? (buyers see this)</span>
              <textarea rows={2} value={offReason} maxLength={300} onChange={(e) => setOffReason(e.target.value)}
                placeholder="The supplier cancelled the run, the price went up…" />
            </label>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn--danger" onClick={() => void callOff()} disabled={busy}>Call it off and refund</button>
              <button className="btn btn--ghost" onClick={() => setCallingOff(false)} disabled={busy}>Keep it running</button>
            </div>
          </div>
        </Modal>
      )}

      {view.state === 'deciding' && (
        <div className="notice notice--warn stack" style={{ gap: 8 }}>
          <span>
            It is {view.toGo} short at {view.committed} of {view.fillThreshold}. Decide
            {view.decisionDueAt && ` by ${formatDate(view.decisionDueAt)}`}, or it cancels and refunds on its own.
          </span>
          <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
            <button className="btn" onClick={() => void proceed()} disabled={busy}>Go ahead with {view.committed}</button>
            <span className="row" style={{ gap: 6 }}>
              <input type="number" inputMode="decimal" min="1" max="365" value={extendDays} aria-label="Extend by days"
                onChange={(e) => setExtendDays(e.target.value)} style={{ width: 64 }} />
              <button className="btn btn--ghost" onClick={() => void extend()} disabled={busy}>Extend (days)</button>
            </span>
            <button className="btn btn--ghost" onClick={cancel} disabled={busy}>Cancel and refund</button>
          </div>
        </div>
      )}

      {ahead && view.whenFull === 'waitlist' && (
        <div className="powait">
          <div className="powait__head">
            <b>Waitlist</b>
            <span className="powait__count">{view.waitlistCount}</span>
          </div>
          {waitlist.length > 0 ? (
            <>
              <p className="powait__hint">
                Accept someone - for the spots they asked for or fewer - and choose how many days they get to pay; it counts as booked once you have the money.
                You can change their spots or time to pay until they pay.
                If they don&apos;t pay in time the spot goes back on its own; reject someone and it goes to the next in line.
              </p>
              {waitingCount > 1 && (
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <button className="btn btn--sm" disabled={busy} onClick={() => void allAtOnce('admit')}><Icon name="check" size={13} /> Accept all {waitingCount}</button>
                  <button className="btn btn--ghost btn--sm" disabled={busy} onClick={() => void allAtOnce('dismiss')}>Reject all</button>
                </div>
              )}
              {Date.parse(view.cutoffAt) <= Date.now() && (
                <p className="powait__due">
                  Bookings have closed. Decide by {formatDate(waitlistDecideBy(view))} - anyone still waiting, or
                  accepted and not paid, is then rejected automatically.
                </p>
              )}
              <div className="pocard__waitlist">
                {waitlist.map((entry, index) => (
                  <div key={entry.id} className={`powait__row${entry.acceptedAt ? ' is-accepted' : ''}`}>
                    <Avatar name={entry.ref.name} size={34} />
                    <div className="powait__who">
                      <PersonLink party={entry.ref} className="roster__name" />
                      <span className="faint">
                        {entry.acceptedAt
                          ? 'Accepted · waiting for their payment'
                          : `#${index + 1 - waitlist.filter((e) => e.acceptedAt).length} in line · joined ${timeAgo(entry.joinedAt)}`}
                      </span>
                    </div>
                    <WaitlistDecide entry={entry} name={entry.ref.name} busy={busy}
                      standardPay={waitlistPayLabel(view.waitlistPayHours).toLowerCase()}
                      onDecide={(decision) => void run(() => api.decidePreOrder(listingId, decision))}
                      message={{ ...message, listingId }} />
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="powait__empty">
              <span aria-hidden="true">⏳</span>
              <span>Nobody is waiting yet. Anyone who joins shows up here for you to accept or reject.</span>
            </p>
          )}
        </div>
      )}

      {editing ? (
        <div className="stack" style={{ gap: 8 }}>
          <div className="field-row">
            <label className="field">
              <span>Spots needed</span>
              <input type="number" inputMode="decimal" min="2" value={threshold} disabled={settled} onChange={(e) => setThreshold(e.target.value)} />
            </label>
            <label className="field">
              <span>Bookings close in (days)</span>
              <input type="number" inputMode="decimal" min="1" max="365" value={days} disabled={settled} onChange={(e) => setDays(e.target.value)} />
            </label>
          </div>
          <ReleaseFields release={release} onRelease={setRelease} released={released} onReleased={setReleased} />
          <div className="stack" style={{ gap: 8 }}>
            <PreOrderRules whenShort={whenShort} onWhenShort={setWhenShort} whenFull={whenFull} onWhenFull={setWhenFull}
              waitlistPayHours={waitlistPayHours} onWaitlistPayHours={setWaitlistPayHours} slipRefund={slipRefund} onSlipRefund={setSlipRefund}
              allowMultiple={allowMultiple} onAllowMultiple={setAllowMultiple} />
          </div>
          {settled && <span className="faint">It is going ahead, so the number and the date are settled.</span>}
          <div className="row" style={{ gap: 8 }}>
            <button className="btn" onClick={() => void save()} disabled={busy}>Save</button>
            <button className="btn btn--ghost" onClick={() => setEditing(false)} disabled={busy}>Cancel</button>
          </div>
        </div>
      ) : (
        <>
          <ul className="posettings">
            <li>
              <span className="posettings__icon" aria-hidden="true">📉</span>
              <span className="posettings__label">If it falls short</span>
              <b>{SHORT_RULE_LABELS[view.whenShort]}</b>
            </li>
            <li>
              <span className="posettings__icon" aria-hidden="true">⏳</span>
              <span className="posettings__label">When full</span>
              <b className={view.whenFull === 'waitlist' ? 'is-on' : ''}>{FULL_RULE_LABELS[view.whenFull]}</b>
            </li>
            {view.whenFull === 'waitlist' && (
              <li>
                <span className="posettings__icon" aria-hidden="true">⏰</span>
                <span className="posettings__label">Waitlist pays by</span>
                <b>{waitlistPayLabel(view.waitlistPayHours)}</b>
              </li>
            )}
            <li>
              <span className="posettings__icon" aria-hidden="true">📅</span>
              <span className="posettings__label">Refund if release date changes</span>
              <b className={view.slipRefund ? 'is-on' : ''}>{view.slipRefund ? 'Allowed' : 'No'}</b>
            </li>
            <li>
              <span className="posettings__icon" aria-hidden="true">🛒</span>
              <span className="posettings__label">More than one each</span>
              <b className={view.allowMultiple ? 'is-on' : ''}>{view.allowMultiple ? 'Allowed' : 'One per buyer'}</b>
            </li>
          </ul>
          <div className="pocard__actions">
            {(view.state === 'open' || view.state === 'nearly') && view.committed > 0 && (
              <button className="btn btn--sm" onClick={() => void proceed()} disabled={busy}>
                Go ahead now with {view.committed}
              </button>
            )}
            <button className="btn btn--ghost btn--sm" onClick={() => setEditing(true)} disabled={busy}>
              <Svg name="edit" size={14} /> Edit pre-order
            </button>
            <button className="btn btn--sm pocard__stop" onClick={cancel} disabled={busy}>
              <Svg name="ban" size={14} /> {ahead ? 'Call off & refund' : 'Call it off'}
            </button>
          </div>
        </>
      )}

      {seller && seller.buyers.length > 0 && <BuyerList listingId={listingId} buyers={seller.buyers} />}

      {problem && <p className="notice notice--error">{problem}</p>}
    </div>
  );
}

/**
 * Everybody in the current run, for the seller: who, how many, paid or not -
 * downloadable as a spreadsheet, and one message to all of them at once.
 */
function BuyerList({ listingId, buyers }: { listingId: string; buyers: NonNullable<PreOrderRoster['seller']>['buyers'] }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Refunds still owed are listed, but they hold no spot and are not in it any more.
  const holding = buyers.filter((buyer) => buyer.payment !== 'refund_due');
  const units = holding.reduce((total, buyer) => total + buyer.units, 0);
  const PAY: Record<string, string> = { paid: 'Paid', deposit: 'Deposit paid', claimed: 'Says paid - check', unpaid: 'Not paid', refund_due: 'Refund due' };
  function download() {
    const quote = (value: string | number) => (/[",\n]/.test(String(value)) ? `"${String(value).replace(/"/g, '""')}"` : String(value));
    const rows = [
      ['Buyer', 'Handle', 'Spots', 'Payment', 'Paid (INR)', 'Total (INR)', 'Ordered', 'Order'],
      ...buyers.map((buyer) => [buyer.ref.name, buyer.ref.handle ? `@${buyer.ref.handle}` : '', buyer.units, PAY[buyer.payment] ?? buyer.payment,
        (buyer.paidMinor / 100).toFixed(2), (buyer.totalMinor / 100).toFixed(2), new Date(buyer.placedAt).toLocaleString('en-IN'), buyer.orderId]),
    ];
    const blob = new Blob([rows.map((row) => row.map(quote).join(',')).join('\n')], { type: 'text/csv' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `preorder-${listingId}-buyers.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }
  async function send() {
    setSending(true);
    setProblem(null);
    try {
      const result = await api.messageCustomers({ buyerIds: [...new Set(holding.map((buyer) => buyer.buyerId))], text: text.trim(), listingId });
      toast(`Sent to ${result.sent} buyer${result.sent === 1 ? '' : 's'}.`, 'ok');
      setWriting(false);
      setText('');
    } catch (err) {
      setProblem(err instanceof ApiRequestError ? err.message : 'Could not send it.');
    } finally {
      setSending(false);
    }
  }
  return (
    <div className="pobuyers">
      <button type="button" className="pobuyers__head" aria-expanded={open} onClick={() => setOpen((now) => !now)}>
        <b>Buyers</b> <span className="faint">{holding.length} order{holding.length === 1 ? '' : 's'} · {units} spot{units === 1 ? '' : 's'}{buyers.length > holding.length ? ` · ${buyers.length - holding.length} refund due` : ''}</span>
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <>
          <ul className="pobuyers__list">
            {buyers.map((buyer) => (
              <li key={buyer.orderId}>
                <PersonLink party={buyer.ref} />
                <span className="faint">{buyer.units} spot{buyer.units === 1 ? '' : 's'}</span>
                <span className={`pobuyers__pay pobuyers__pay--${buyer.payment}`}>{PAY[buyer.payment]}</span>
                <Link to={`/order/${buyer.orderId}`} className="faint">Order ›</Link>
              </li>
            ))}
          </ul>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn--ghost btn--sm" onClick={download}>Download CSV</button>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setWriting(true)}>Message everyone</button>
          </div>
          {writing && (
            <div className="stack" style={{ gap: 6 }}>
              <textarea rows={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} aria-label="Message to every buyer"
                placeholder="An update for everyone in this pre-order…" />
              {problem && <p className="notice notice--error">{problem}</p>}
              <div className="row" style={{ gap: 8 }}>
                <button type="button" className="btn btn--sm" disabled={sending || text.trim().length < 4} onClick={() => void send()}>{sending ? 'Sending…' : 'Send to all'}</button>
                <button type="button" className="btn btn--quiet btn--sm" onClick={() => setWriting(false)}>Cancel</button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/**
 * The listing's own copy of the campaign, brought in line with a roster the
 * server just answered with - so the tiles above ("Booking open till") show
 * the new date at once rather than after a reload.
 */
function withView(listing: ListingDetail['listing'], roster: PreOrderRoster): ListingDetail['listing'] {
  if (!listing.preOrder) return listing;
  const view = roster.preOrder;
  return {
    ...listing,
    preOrder: {
      ...listing.preOrder,
      cutoffAt: view.cutoffAt, fillThreshold: view.fillThreshold, filledCount: view.filledCount,
      closedAt: view.closedAt, decisionDueAt: view.decisionDueAt, whenShort: view.whenShort, whenFull: view.whenFull,
      allowMultiple: view.allowMultiple, releaseAt: view.releaseAt, released: view.released,
      waitlistPayHours: view.waitlistPayHours, slipRefund: view.slipRefund,
      proceededShortAt: view.proceededShort ? listing.preOrder.proceededShortAt ?? new Date().toISOString() : null,
    },
  };
}

/** How full the group buy is, as a ring that fills in when it arrives. */
function FillRing({ done, of }: { done: number; of: number }) {
  const share = of > 0 ? Math.min(1, done / of) : 0;
  const c = 2 * Math.PI * 26;
  return (
    <span className="fillring" aria-hidden="true">
      <svg width="64" height="64" viewBox="0 0 64 64">
        <circle cx="32" cy="32" r="26" className="fillring__track" />
        <circle cx="32" cy="32" r="26" className="fillring__bar" strokeDasharray={c}
          style={{ ['--from' as string]: c, strokeDashoffset: c * (1 - share) }} />
      </svg>
      <b>{Math.round(share * 100)}%</b>
    </span>
  );
}

/**
 * The item as a picture to share. A pre-order still filling asks for help
 * filling it - the reason a friend would open it; the shop's own item reads
 * as a new drop; anything else as a find. When the shop gives buyers money
 * off through a link, the sharer's picture and message lead with it.
 */
function listingShareSpec(data: ListingDetail): ShareSpec {
  const { listing, seller } = data;
  const lead = [...(listing.photos ?? [])].sort((a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary)))[0]?.url ?? null;
  const pre = listing.preOrder && listing.preOrder.fillThreshold > 0 ? listing.preOrder : null;
  // A spot held for somebody accepted off the waitlist is not one a friend can fill.
  const held = data.preOrder?.preOrder.whenFull === 'waitlist' ? data.preOrder.preOrder.acceptedCount : 0;
  const joined = pre ? Math.min(pre.fillThreshold, pre.filledCount + held) : 0;
  const left = pre ? pre.fillThreshold - joined : 0;
  const filling = Boolean(pre && left > 0);
  const shop = seller?.storefrontName ?? 'Figmark';
  const price = formatMoney(listing.priceMinor, listing.currency);
  // Only a sharer's own affiliate link takes money off; the shop sharing its own item sends a plain one.
  const viaLink = Boolean(data.affiliate?.canShare) && !data.isOwn;
  const off = viaLink && data.affiliate?.buyerOffMinor ? formatMoney(data.affiliate.buyerOffMinor, listing.currency) : null;
  const deal = off && data.affiliate?.buyerOffMinor
    ? formatMoney(Math.max(100, listing.priceMinor - data.affiliate.buyerOffMinor), listing.currency)
    : null;
  // Through the link it costs less, so the caption says what the friend will pay.
  const pays = deal ? `${deal} (was ${price})` : price;
  const caption = filling
    ? `${left} spot${left === 1 ? '' : 's'} left in this pre-order: ${listing.title} at ${pays}. It ships when it fills 👇`
    : data.isOwn ? `New drop: ${listing.title} at ${price} 🔥` : `Found this on Figmark: ${listing.title} at ${pays} ✨`;
  return {
    kind: filling ? 'fill' : 'item',
    moment: {
      photo: lead,
      title: listing.title,
      detail: pre ? 'Pre-order · Buyer Protection' : 'Buyer Protection on Figmark',
      price,
      fill: pre ? { joined, threshold: pre.fillThreshold } : null,
      headline: filling ? 'Help fill this pre-order' : data.isOwn ? 'New drop' : off ? 'Grab this with me' : 'Look what I found',
      discount: off,
      deal,
      seed: listing.id,
      badge: shopBadge(seller, shop),
    },
    link: { to: 'item', listingId: listing.id, moment: filling ? 'fill' : undefined, affiliate: viaLink, own: data.isOwn },
    caption: off ? `🎁 Get ${off} off with my link! ${caption}` : caption,
    target: listing.id,
    storeId: data.isOwn ? listing.sellerId : null,
  };
}

/** A share bar under the buy box: WhatsApp-first, because that is where pre-orders fill. */
function ListingShare({ spec, onOpen }: { spec: ShareSpec; onOpen: () => void }) {
  const theme = themeOf(spec.kind);
  const filling = spec.kind === 'fill';
  return (
    <button type="button" className={`lshare${filling ? ' lshare--fill' : ''}`} onClick={onOpen}
      style={{ ['--lshare-from' as string]: theme.from, ['--lshare-to' as string]: theme.to }}>
      <span className="lshare__icon" aria-hidden="true">{filling ? '⏳' : '📣'}</span>
      <span className="lshare__text">
        <b>{filling ? `${spotsLeft(spec)} left - help fill it` : 'Share this'}</b>
        <small>{filling ? 'Send it to a WhatsApp group - friends who join fill it faster.' : 'A picture for your Status or story, or straight to WhatsApp.'}</small>
      </span>
      <span className="lshare__go">Share</span>
    </button>
  );
}

function spotsLeft(spec: ShareSpec): string {
  const left = spec.moment.fill ? spec.moment.fill.threshold - spec.moment.fill.joined : 0;
  return `${left} spot${left === 1 ? '' : 's'}`;
}

/**
 * "Tell me when it's back" on a sold-out item: one tap, and the next time the
 * shop puts stock back the bell rings. How many are waiting is shown, which
 * is also something the shop reads.
 */
function RestockButton({ listingId, initial, lock, held = false }: {
  listingId: string;
  initial: { on: boolean; count: number; place?: number | null };
  lock: string;
  /** Somebody else is paying for it: told if they do not finish, or when the seller puts it on sale again. */
  held?: boolean;
}) {
  const { gate } = useSession();
  const [state, setState] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setState(initial), [initial]);

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      setState(await api.restockAlert(listingId, !state.on));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not set that.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="buybox__restock">
      <button type="button" className={`btn btn--block ${state.on ? 'btn--quiet' : 'btn--ghost'}${lock}`} aria-pressed={state.on}
        disabled={busy} onClick={gate(() => void toggle(), 'Sign in to be told when it is back.')}>
        {held
          ? state.on ? `🎟️ You are in line${state.place ? ` (#${state.place})` : ''}` : '🎟️ Join the line - no payment needed'
          : state.on ? `🔔 We will tell you when it is back${state.place ? ` (#${state.place} in line)` : ''}` : '🔔 Tell me when it is back'}
      </button>
      {held && (
        <small className="faint">
          {state.on
            ? state.place === 1
              ? 'You are first. If this buyer does not finish, it is yours to buy first for an hour.'
              : 'If this buyer does not finish, we tell you. The first in line gets an hour to buy it first.'
            : 'If this buyer does not finish, the first in line gets an hour to buy it before anybody else.'}
        </small>
      )}
      {state.count > 0 && (
        <small className="faint">{state.count === 1 ? '1 person is' : `${state.count} people are`} in line for it</small>
      )}
      {error && <small className="notice notice--error">{error}</small>}
    </div>
  );
}

/**
 * "Make an offer": a price, said plainly, before the chat opens.
 *
 * The offer goes to the shop as a message about this item, which is where the
 * shop already answers one - with a private deal at the agreed price, or a no.
 * Starts a tenth under the asking price, rounded to a tidy figure.
 */
function OfferDialog({ priceMinor, currency, shop, onClose, onSend }: {
  priceMinor: number;
  currency: string;
  shop: string;
  onClose: () => void;
  onSend: (offerMinor: number) => void;
}) {
  const step = priceMinor >= 100_000 ? 10_000 : priceMinor >= 10_000 ? 1_000 : 100;
  const start = Math.max(step, Math.round((priceMinor * 0.9) / step) * step);
  const [rupees, setRupees] = useState(String(Math.round(start / 100)));
  const offerMinor = Math.round(Number(rupees) * 100);
  const valid = Number.isFinite(offerMinor) && offerMinor > 0 && offerMinor < priceMinor;
  const off = valid ? Math.round(((priceMinor - offerMinor) / priceMinor) * 100) : 0;
  return (
    <Modal title="Make an offer" onClose={onClose}>
      <form className="stack" style={{ gap: 12 }} onSubmit={(event) => { event.preventDefault(); if (valid) onSend(offerMinor); }}>
        <p className="faint" style={{ margin: 0 }}>
          Asking price <b>{formatMoney(priceMinor, currency)}</b>. {shop} can accept with a private deal at your price, or reply.
        </p>
        <label className="field">
          <span>Your offer (₹)</span>
          <input type="number" inputMode="numeric" min="1" value={rupees} autoFocus={HAS_KEYBOARD}
            onChange={(event) => setRupees(event.target.value)} aria-describedby="offer-note" />
        </label>
        <small id="offer-note" className={valid ? 'faint' : 'notice notice--warn'}>
          {valid ? `${off}% under the asking price.` : 'An offer is a number under the asking price.'}
        </small>
        <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn btn--ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn" disabled={!valid}>Send offer</button>
        </div>
      </form>
    </Modal>
  );
}

/* ── Views and how people feel about it ───────────────────────────────── */

/** Views, saves and talk under an item, with the mood they add up to. */
function ListingBuzz({ listing, reactions, comments, wanting = 0, reviews = null }: {
  listing: Pick<Listing, 'viewCount' | 'likeCount' | 'soldCount'>;
  reactions: Partial<Record<ReactionKind, number>>;
  comments: number;
  wanting?: number;
  reviews?: OwnerReviews | null;
}) {
  const views = listing.viewCount ?? 0;
  const saves = listing.likeCount ?? 0;
  const buzz = buzzOf({ views, saves, sold: listing.soldCount ?? 0, wanting, reactions, reviews });
  const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;
  return (
    <div className={`lbuzz lbuzz--${buzz.tone}`}
      aria-label={[plural(views, 'view'), plural(saves, 'save'), ...(buzz.tone === 'new' ? [] : [buzz.label])].join(', ')}>
      <span className="lbuzz__stat"><Svg name="eye" size={14} />{plural(views, 'view')}</span>
      <span className="lbuzz__stat"><Svg name="heart" size={14} />{plural(saves, 'save')}</span>
      {comments > 0 && <span className="lbuzz__stat"><Svg name="chat" size={14} />{plural(comments, 'comment')}</span>}
      {/* Nothing to read a mood from yet: the counts say it, without a "Just listed" to add. */}
      {buzz.tone !== 'new' && (
        <span className="lbuzz__mood" title={moodSource(buzz, plural)}>
          {buzz.top.length > 0 && <span className="lbuzz__emoji" aria-hidden="true">{buzz.top.map((kind) => REACTION_META[kind].emoji).join('')}</span>}
          {buzz.label}
        </span>
      )}
    </div>
  );
}

/** Where the mood word came from, for a long press on it. */
function moodSource(buzz: ReturnType<typeof buzzOf>, plural: (n: number, one: string) => string): string {
  if (buzz.basis === 'feedback') {
    return `From ${[buzz.reacted && `${plural(buzz.reacted, 'reaction')} on comments`,
      buzz.reviewed && `${plural(buzz.reviewed, 'owner review')} on its Product DNA`].filter(Boolean).join(' and ')}`;
  }
  if (buzz.basis === 'behaviour') return `${Math.round(buzz.saveRate * 100)}% of people who looked saved it`;
  return buzz.tone === 'hot' ? 'From sales and people waiting for a restock' : 'From views and saves';
}
