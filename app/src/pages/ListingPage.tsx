import { CreditChip, ProBadge } from '../components/Billing';
import { OffersBlock } from '../components/OffersBlock';
import { viewSourceFor } from '../cameFrom';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ApiRequestError, api, type ListingDetail, type PreOrderRoster } from '../api';
import { Avatar, Icon, Modal, PersonLink, Thumb, useConfirm, PageError } from '../components/ui';
import { useToast } from '../components/Feedback';
import { rememberViewed } from '../recentViews';
import { PageLoading } from '../components/Feedback';
import { SuccessMoment, firstTime } from '../components/SuccessMoment';
import { ServiceNudge } from '../components/ServiceCards';
import { haptic } from '../haptics';
import { BackLink } from '../components/ScrollManager';
import { useSave } from '../components/useSave';
import { Canopy, DetailBlocks, Gallery, Svg, Urgency } from '../components/ListingBlocks';
import { PieceBoard, piecesCount } from '../components/Pieces';
import { HeartPop, PixelHeart } from '../components/PixelHeart';
import { ProtectedNote, SellerTick } from '../components/Trust';
import { ListingPosts } from '../components/ListingPosts';
import { ListingDna } from '../components/DnaKit';
import { DnaCheckFlow } from '../components/DnaCheck';
import { cameFromListing } from '../dnaCameFrom';
import { Glyph, RarityRibbon } from '../components/Quest';
import { BumpHelp, InfoTip, useBump } from '../components/QuestKit';
import { listingRarity } from '@shared/quest';
import { factsOf, pieceFactsLine } from '@shared/catalog';
import { etaLabel } from '@shared/delivery-eta';
import { confirmLabel } from '@shared/customers';
import { FillBlock } from '../components/FillMeter';
import { brandHueFor, daysUntil, formatDate, formatDateTime, formatMoney, timeAgo } from '../format';
import { PreOrderRules, ReleaseFields, isoInDays } from '../components/ListingForm';
import { FULL_RULE_LABELS, SHORT_RULE_LABELS, isTakingBookings, monthIso, monthOf, releaseLine, releaseWindow } from '@shared/preorder';
import { useSession } from '../session';
import { shopStatusMessage } from '@shared/shop-status';
import { advanceMinor, isExpired, isMultiple } from '@shared/payments';
import { EditListingDialog, StockChip } from '../components/Buy';
import { AffiliateCard, ReferredBy, SimilarItems } from '../components/Affiliate';
import { ShippingLine } from '../components/Offers';
import { AFFILIATE_PARAM } from '@shared/affiliate';
import { shopBadge, useShareSheet, type ShareSpec } from '../components/ShareKit';
import { themeOf } from '../components/momentCard';
import { ShopDriveBanner, SpreadNudge, SpreadStudio } from '../components/SpreadKit';
import '../styles/ListingPage.css';

/** What each verification tier means, in a line. */
const TIER_NOTES: Record<string, string> = {
  unverified: 'Not verified yet',
  verified: 'ID, phone and bank checked',
  pro: 'Registered business, deposit held',
};

export function ListingPage() {
  const { id = '' } = useParams();
  const { user, gate } = useSession();
  const navigate = useNavigate();
  const bumpItem = useBump();
  // Anything here a guest reaches for opens the sign-in popup; they stay on this item.
  const lock = user ? '' : ' is-locked';
  const lockMark = user ? null : <span className="lockmark" aria-hidden="true">🔒</span>;
  // Who sent them here, if anybody. Carried into the pledge and the order so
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
  /** What the last press said, and whether it went through. */
  const [action, setAction] = useState<{ text: string; ok: boolean } | null>(null);
  const [quantity, setQuantity] = useState(1);
  /** The offer whose details and terms are open, from the row or the wholesale callout. */
  const [busy, setBusy] = useState(false);
  /** On a listing sold piece by piece, "Pick & buy" (or the shop's "See the listings") opens the photo to pick from, as a popup. */
  const [boardOpen, setBoardOpen] = useState(false);
  const [editing, setEditing] = useState(false);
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
    setAction(null);
    setQuantity(1);
    void api
      .listing(id, ref, viewSourceFor(params))
      .then((result) => !cancelled && setData(result))
      .catch((err: Error) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- where they came from is read once, as the item opens
  }, [id, ref]);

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

  if (error) return <PageError message={error} />;
  if (!data) return <PageLoading label="Loading the item" shape="listing" />;

  const { listing, seller, comments } = data;
  // A shop that is paused or closed takes no orders: Buy is greyed out and says why.
  const shut = !data.isOwn && seller?.orderState && seller.orderState !== 'open'
    ? { state: seller.orderState, until: seller.orderUntil ?? null }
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
      const placed = await api.order(listing.id, quantity, via, ref, fromPost);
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
      await api.order(listing.id, quantity, via, ref, fromPost);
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
  // What can be bought from here at all: not the shop's own, not taken down or expired.
  const buyable = !data.isOwn && listing.status !== 'archived' && !isExpired(listing);
  // A pre-order books one place at a time; anything else up to what is left.
  const maxQuantity = listing.preOrder ? 1 : isMultiple(listing) ? 20 : Math.min(20, listing.quantityAvailable);

  const buyBox = (
    <div className="buybox rise" style={{ ['--i' as string]: 1 }} ref={boxRef}>
      <div className="buybox__top">
        {linkOff > 0 ? (
          <span className="buybox__price">
            {formatMoney(Math.max(100, listing.priceMinor - linkOff), listing.currency)}{' '}
            <s className="buybox__was">{formatMoney(listing.priceMinor, listing.currency)}</s>
          </span>
        ) : <span className="buybox__price">{byPiece && <small className="buybox__from">from </small>}{formatMoney(listing.priceMinor, listing.currency)}</span>}
        {byPiece && listing.quantityAvailable > 0
          ? <span className="badge badge--accent">{piecesCount(pieces)}</span>
          : isMultiple(listing) || listing.quantityAvailable > 0
          ? <StockChip listing={listing} />
          : <span className="badge badge--danger">Sold out</span>}
      </div>
      {listing.deliveryEta ? (
        <p className="buybox__adv">
          {/* A pre-order waiting on its release counts the days from then, in a window, never a day. */}
          <Svg name="ship" size={15} />{' '}
          {listing.preOrder && !listing.preOrder.released && releaseWindow(listing.preOrder.releaseAt)
            ? <>Arrives in <b>{etaLabel(listing.deliveryEta)}</b>, after the release around <b>{releaseWindow(listing.preOrder.releaseAt)!.label}</b></>
            : <>Arrives in <b>{etaLabel(listing.deliveryEta)}</b> from the order</>}
        </p>
      ) : null}
      {/* Shipping is said beside the price and never added to it. */}
      <ShippingLine shippingMinor={listing.shippingMinor} offers={listing.offers} currency={listing.currency} />
      {listing.advancePercent ? (
        <p className="buybox__adv">
          <Svg name="coin" size={15} /> Book with{' '}
          <b>{formatMoney(advanceMinor(listing.priceMinor, listing.advancePercent), listing.currency)}</b>{' '}
          ({listing.advancePercent}%) now, the rest later
        </p>
      ) : null}

      {/* Every offer and the shop's loyalty card, in one block. */}
      <OffersBlock offers={listing.offers} priceMinor={listing.priceMinor} currency={listing.currency}
        quantity={quantity} sellerId={listing.sellerId} listingId={listing.id} />

      {action && <p className={`notice ${action.ok ? 'notice--ok' : 'notice--error'}`}>{action.text}</p>}

      {data.isOwn ? (
        <div className="buybox__acts buybox__acts--own">
          <button className="btn buybox__buy" onClick={() => setEditing(true)}>
            {isExpired(listing) ? 'Make available again' : 'Edit, quantity or delete'}
          </button>
          {byPiece && photos[0] && (
            <button type="button" className="btn btn--ghost buybox__see" onClick={openBoard}>
              <Svg name="tag" size={15} /> See the listings
            </button>
          )}
          <span className="buybox__bump">
            <button className="buybox__bumpbtn" onClick={() => void bump()} disabled={busy}>
              <span className="buybox__bumpicon" aria-hidden="true"><Glyph name="bolt" size={14} /></span>
              <span className="buybox__bumptext"><b>Bump</b><small>Top of the feed for 24h</small></span>
            </button>
            <InfoTip label="What Bump does"><BumpHelp /></InfoTip>
          </span>
          {/* The next one of the same thing - another size, colour, or the next
              run - starts from this one instead of an empty form. This item is
              untouched; only a new listing is made. */}
          <button type="button" className="buybox__bumpbtn buybox__bumpbtn--plain" disabled={busy}
            onClick={() => navigate(`/sell?store=${encodeURIComponent(listing.sellerId)}`, {
              state: {
                title: listing.title,
                description: listing.description,
                category: listing.category,
                condition: listing.condition,
                attributes: listing.attributes,
                tags: listing.tags,
                photos: listing.photos.map((photo) => ({ blobName: photo.blobName, url: photo.url, isPrimary: photo.isPrimary })),
                priceMinor: listing.priceMinor,
                copyOf: { id: listing.id, title: listing.title },
              },
            })}>
            <span className="buybox__bumpicon" aria-hidden="true"><Icon name="plus" size={14} /></span>
            <span className="buybox__bumptext"><b>List another</b><small>Starts from this one</small></span>
          </button>
        </div>
      ) : listing.status === 'archived' ? (
        <p className="notice notice--warn">The seller has taken this item down. It can no longer be bought.</p>
      ) : isExpired(listing) ? (
        <p className="notice notice--warn">This item has expired and can no longer be bought.</p>
      ) : byPiece && !shut ? null : (
        <div className="buybox__acts">
          {/* More than one to be had: how many, before the checkout opens. */}
          {maxQuantity > 1 && !byPiece && (
            <span className="qtystep" role="group" aria-label="Quantity">
              <button type="button" onClick={() => setQuantity((n) => Math.max(1, n - 1))}
                disabled={busy || quantity <= 1} aria-label="One fewer">−</button>
              <b aria-live="polite">{quantity}</b>
              <button type="button" onClick={() => setQuantity((n) => Math.min(maxQuantity, n + 1))}
                disabled={busy || quantity >= maxQuantity} aria-label="One more">+</button>
            </span>
          )}
          {/* No purchase on an expired item. The server refuses it too. */}
          {/* Sold piece by piece, Pick & buy floats at the bottom of the screen instead. */}
          {shut ? (
            <button className="btn btn--lg buybox__buy is-shut" disabled aria-describedby="buybox-shut">
              {shut.state === 'paused' ? 'Orders paused' : 'Shop closed'}
            </button>
          ) : byPiece ? null : (
            <button className={`btn btn--lg buybox__buy${lock}`} onClick={gate(() => buy(), 'Sign in to buy this item.')}
              disabled={busy || !inStock}>
              {busy ? <span className="buybox__opening">Working on it</span> : <>{lockMark}{listing.preOrder ? 'Buy a place now' : 'Buy now'}</>}
            </button>
          )}
          {!shut && !byPiece && (
            <button type="button" className={`btn btn--ghost buybox__cart${lock}`} aria-label="Add to cart" title="Add to cart"
              onClick={gate(() => addToCart(), 'Sign in to add it to your cart.')} disabled={busy || !inStock}>
              <Svg name="cart" size={18} />
            </button>
          )}
        </div>
      )}
      {/* Nobody can buy right now, but the items in the photo can still be looked at. */}
      {byPiece && photos[0] && !data.isOwn && (!buyable || shut) && (
        <button type="button" className="btn btn--ghost buybox__see" onClick={openBoard}>
          <Svg name="tag" size={15} /> See the items
        </button>
      )}
      {shut && !isExpired(listing) && listing.status !== 'archived' && (
        <p id="buybox-shut" className={`buybox__shut buybox__shut--${shut.state}`}>{shopStatusMessage(shut)}</p>
      )}
      {data.firstDibs?.open && !data.isOwn && (
        <p className={`notice ${data.firstDibs.mine ? 'notice--ok' : 'notice--warn'} buybox__dibs`}>
          🗳️ {data.firstDibs.mine
            ? <>You voted for this, so it is yours first until <b>{formatDateTime(data.firstDibs.until)}</b>.</>
            : <>Stocked from a poll: the people who voted get first dibs until <b>{formatDateTime(data.firstDibs.until)}</b>. Then anybody can buy.</>}
        </p>
      )}
      {/* Sold out: be told the moment it is back, instead of checking. */}
      {!data.isOwn && listing.status === 'sold_out' && !isExpired(listing) && (
        <RestockButton listingId={listing.id} initial={data.restockAlert ?? { on: false, count: 0 }} lock={lock} />
      )}
      {/* A question, a bargain, "is it still there" - asked with the item
          attached, so the shop knows exactly which one. */}
      {!data.isOwn && seller?.username && (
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
      {!data.isOwn && !isExpired(listing) && (
        <p className="buybox__fine">
          {!user ? '🔒 Sign in to buy or save. ' : ''}Nothing is charged yet — you choose how to pay on the next screen.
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
            {/* The facts a buyer checks before reading a word of the
                description: what it is, what shape it is in, whether it is
                the real thing, and the size. */}
            {(facts.details.length > 0 || facts.authenticity) && (
              <dl className="specs">
                <div className="specs__row">
                  <dt>Condition</dt>
                  <dd>{facts.condition}</dd>
                </div>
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
                extra={listing.privateFor ? undefined : <DnaCheckFlow listingId={listing.id} title={listing.title} compact
                  onEdit={() => { setLive(null); setEditing(true); }} />}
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
            {!listing.privateFor && <ListingDna listingId={listing.id} onFound={(dna) => setDnaId(dna?.id ?? null)} />}
            {/* The shop's own check, once the "It's live!" moment is gone - or opened from a notification. */}
            {data.isOwn && !listing.privateFor && !live && (
              <div ref={checkRef}><DnaCheckFlow listingId={listing.id} title={listing.title}
                onEdit={() => setEditing(true)} /></div>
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

          {data.preOrder && (
            <PreOrderPanel
              listingId={listing.id}
              roster={data.preOrder}
              estimatedDispatchAt={data.estimatedDispatchAt}
              eta={etaLabel(listing.deliveryEta)}
              canJoin={!data.isOwn}
              shut={shut ? shopStatusMessage(shut) : null}
              canRun={data.isOwn}
              meId={user?.id ?? null}
              via={via}
              onChange={(roster) => setData((prev) => (prev ? { ...prev, preOrder: roster } : prev))}
            />
          )}

          <ListingPosts listingId={listing.id} sellerId={listing.sellerId} posts={comments}
            shopName={seller?.storefrontName} dnaId={listing.privateFor ? null : dnaId}
            onChange={(posts) => setData((prev) => (prev ? { ...prev, comments: posts } : prev))} />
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
                {seller.rated === false ? (
                  <div className="sellercard__stat">
                    <dt><Svg name="star" size={13} /> Trust</dt>
                    <dd>Not rated yet</dd>
                    <dd className="sellercard__note">Rated once buyers complete orders</dd>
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
      <SimilarItems listingId={listing.id} />
      {/* The price and Buy, kept in reach once the buy box has scrolled away.
          Sold piece by piece, Pick & buy floats from the start, until the photo
          to pick from is open: its own bar takes over from there. */}
      {buyable && !shut && (byPiece || boxGone) && createPortal(
        <div className="buybar" role="region" aria-label="Buy this item">
          <span className="buybar__what">
            <span className="buybar__title">{listing.title}</span>
            <b className="buybar__price">{byPiece && <small className="buybox__from">from </small>}{formatMoney(linkOff > 0 ? Math.max(100, listing.priceMinor - linkOff) : listing.priceMinor, listing.currency)}</b>
          </span>
          {!byPiece && (
            <button type="button" className={`btn btn--ghost buybar__cart${lock}`} aria-label="Add to cart"
              onClick={gate(() => addToCart(), 'Sign in to add it to your cart.')} disabled={busy || !inStock}>
              <Svg name="cart" size={17} />
            </button>
          )}
          <button type="button" className={`btn buybar__buy${lock}`} onClick={byPiece ? openBoard : gate(() => buy(), 'Sign in to buy this item.')}
            disabled={busy || !inStock}>
            {inStock ? (listing.preOrder ? 'Buy a place' : byPiece ? 'Pick & buy' : 'Buy now') : 'Sold out'}
          </button>
        </div>,
        document.body,
      )}
      {editing && (
        <EditListingDialog listing={listing} onClose={() => setEditing(false)}
          onSaved={(saved) => {
            setEditing(false);
            if (!saved) navigate('/shop');
            else setData((prev) => (prev ? { ...prev, listing: { ...prev.listing, ...saved } } : prev));
          }} />
      )}
    </main>
  );
}

/**
 * Demand pooling, as the buyer sees it - and as a group rather than a bar.
 *
 * Says nothing about shipment lots: which consignment this rides in, who
 * else is in it and where it currently sits are the seller's business. What a
 * buyer needs is how close this is to going ahead, who else is in, when booking
 * closes, and roughly when it ships.
 *
 * The free step is deliberately first and deliberately smaller than the paid
 * one. Somebody who pledges has told the seller something true at no cost to
 * themselves; somebody who is asked to pay into a lot that may never happen
 * mostly just leaves, and a bar at zero recruits nobody.
 */
function PreOrderPanel({
  listingId,
  roster,
  estimatedDispatchAt,
  eta = null,
  canJoin,
  canRun,
  meId,
  via,
  onChange,
  shut = null,
}: {
  listingId: string;
  roster: PreOrderRoster;
  estimatedDispatchAt: string | null;
  /** The item's own delivery time, "45–50 days", said beside the release. */
  eta?: string | null;
  canJoin: boolean;
  /** The reader runs this campaign: the seller, or a manager of their store. */
  canRun: boolean;
  /** The reader's own id, which is what a share link credits. */
  meId: string | null;
  via: string | null;
  onChange: (roster: PreOrderRoster) => void;
  /** Why nobody can join right now: the shop is paused or closed. */
  shut?: string | null;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const { user, gate } = useSession();

  const view = roster.preOrder;
  const mine = roster.mine;
  const open = view.state === 'open' || view.state === 'nearly';
  const ahead = view.state === 'called' || view.state === 'going';
  // After it is going ahead, a newcomer can only queue - and only where the
  // seller chose a waitlist. Somebody already in has a place to book instead.
  const canQueue = ahead && view.whenFull === 'waitlist' && !mine?.pledged && !mine?.booked;

  const BADGE: Record<PreOrderRoster['preOrder']['state'], { tone: string; label: string }> = {
    open: { tone: 'warn', label: 'Booking open' },
    nearly: { tone: 'warn', label: 'Nearly there' },
    called: { tone: 'ok', label: 'Going ahead' },
    going: { tone: 'ok', label: 'Going ahead' },
    deciding: { tone: 'warn', label: 'Seller deciding' },
    closed: { tone: 'danger', label: view.committed >= view.fillThreshold ? 'Called off' : "Didn't fill" },
  };
  const badge = BADGE[view.state];

  async function change(body: { units?: number; listed?: boolean } = {}) {
    setBusy(true);
    setProblem(null);
    try {
      onChange(await api.pledge(listingId, { ...body, via }));
    } catch (err) {
      setProblem(err instanceof ApiRequestError ? err.message : 'Could not do that.');
    } finally {
      setBusy(false);
    }
  }

  /**
   * The share link, carrying who is sharing it.
   *
   * Written as a full URL rather than a route because it leaves the app: the
   * point of sharing a group-buy is the people who are not in it yet.
   */
  async function share() {
    // Credited only when the person sharing it is actually in the thing they
    // are recommending. Recruiting for a lot you would not join yourself is
    // how somebody spends their reputation without noticing.
    const url = `${window.location.origin}/listing/${listingId}${
      mine && meId ? `?via=${encodeURIComponent(meId)}` : ''
    }`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setProblem(url);
    }
  }

  return (
    <section className="pocard rise" style={{ ['--i' as string]: 2 }}>
      <div className="pocard__head">
        <FillRing done={view.committed} of={view.fillThreshold} />
        <div className="pocard__what">
          <span className="pocard__eyebrow"><Svg name="users" size={13} /> Group pre-order</span>
          <b className="pocard__title">{view.committed} of {view.fillThreshold} joined</b>
          <span className="faint">
            {view.committed >= view.fillThreshold ? 'Filled' : `${view.fillThreshold - view.committed} more to go`}
          </span>
        </div>
        <span className={`badge badge--${badge.tone}`}>{badge.label}</span>
      </div>

      <FillBlock view={view} people={roster.people} unlisted={roster.unlisted} />

      {view.state !== 'closed' && releaseLine(view) && (
        <p className="pocard__note">
          <Svg name="calendar" size={13} /> {releaseLine(view, eta)}.
          {view.released ? '' : ' The release month is tentative: the seller will tell you if it moves.'}
        </p>
      )}

      <p className="pocard__note">
        {view.state === 'closed' ? (
          <>
            {view.committed >= view.fillThreshold
              ? 'The seller called it off, so no order was placed.'
              : `It closed ${view.fillThreshold - view.committed} short, so the seller placed no order.`}{' '}
            Bookings are refunded in full and pledges were never charged.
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
              ? `The seller is going ahead with the ${view.committed} committed.`
              : `It reached ${view.fillThreshold}, so the seller is placing the order.`}
            {view.pledgedCount > 0 && ' Pledges are being called in for payment now.'}
            {estimatedDispatchAt && ` Ships around ${formatDate(estimatedDispatchAt)}.`}
            {view.whenFull === 'waitlist' && view.waitlistCount > 0 && ` ${view.waitlistCount} waiting for a place.`}
            {view.whenFull === 'close' && ' The seller is not taking more.'}
          </>
        ) : (
          <>
            The seller places the order at {view.fillThreshold}. A pledge (“I&rsquo;m in”) costs nothing
            now and is called in for payment — within a day — the moment it fills. Nobody pays a pledge
            for a lot that does not happen. “Buy a place now” is an ordinary checkout instead.{view.whenShort === 'proceed' && ' If it is short at the close, the seller goes ahead anyway.'}
          </>
        )}
      </p>

      {problem && <p className="notice notice--error">{problem}</p>}

      {mine?.dueAt && mine.pledged && (
        <p className="notice notice--warn">
          Your place is being called in. Book it by {formatDate(mine.dueAt)} or it goes to whoever is behind you.
        </p>
      )}

      {canJoin && canQueue && (
        <div className="row">
          <button className={`btn${mine?.waitlisted ? ' btn--ghost' : ''}${user ? '' : ' is-locked'}`} style={{ flex: 1 }}
            onClick={gate(() => change(), 'Sign in to join the waitlist.')} disabled={busy || Boolean(shut && !mine?.waitlisted)}>
            {!user && <span className="lockmark" aria-hidden="true">🔒</span>}
            {mine?.waitlisted ? <><Icon name="check" size={14} /> On the waitlist · #{mine.waitlisted}</> : '+ Join the waitlist'}
          </button>
        </div>
      )}

      {canRun && view.state !== 'closed' && (
        <PreOrderControls listingId={listingId} view={view} onChange={onChange} />
      )}

      {canJoin && shut && (open || canQueue) && <p className="notice notice--warn">{shut}</p>}
      {canJoin && open && (
        <div className="stack" style={{ gap: 10 }}>
          <div className="row">
            <button className={`btn${mine?.pledged ? ' btn--ghost' : ''}${user ? '' : ' is-locked'}`} style={{ flex: 1 }}
              onClick={gate(() => change(), 'Sign in to join this pre-order.')} disabled={busy || Boolean(shut && !mine?.pledged)}>
              {!user && <span className="lockmark" aria-hidden="true">🔒</span>}
              {mine?.pledged ? (
                <><Icon name="check" size={14} /> You&rsquo;re in</>
              ) : mine?.booked ? (
                '+ One more'
              ) : (
                "+ I'm in"
              )}
            </button>
            <button className="btn btn--ghost" onClick={() => void share()} disabled={busy}>
              {copied ? 'Link copied' : '↗ Bring someone in'}
            </button>
          </div>

          {mine?.pledged && (
            <label className="row" style={{ gap: 8, fontSize: 'var(--t-sm)', color: 'var(--text-dim)' }}>
              <input type="checkbox" checked={mine.listed} disabled={busy}
                onChange={(event) => void change({ listed: event.target.checked })} />
              Show my name to other people looking at this
            </label>
          )}
        </div>
      )}

      {roster.brought.length > 0 && (
        <p className="notice notice--info">
          You brought {roster.brought.length}{' '}
          {roster.brought.length === 1 ? 'person' : 'people'} in:{' '}
          {roster.brought.map((ref, index) => (
            <span key={`${ref.name}-${index}`}>
              {index > 0 && ', '}
              <PersonLink party={ref} />
            </span>
          ))}
          .
        </p>
      )}

      <Roster roster={roster} />
    </section>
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
function PreOrderControls({ listingId, view, onChange }: {
  listingId: string;
  view: PreOrderRoster['preOrder'];
  onChange: (roster: PreOrderRoster) => void;
}) {
  const ahead = view.state === 'called' || view.state === 'going';
  const [editing, setEditing] = useState(false);
  const [threshold, setThreshold] = useState(String(view.fillThreshold));
  const [days, setDays] = useState(String(Math.max(1, daysUntil(view.cutoffAt))));
  const [whenShort, setWhenShort] = useState(view.whenShort);
  const [whenFull, setWhenFull] = useState(view.whenFull);
  const [release, setRelease] = useState(monthOf(view.releaseAt));
  const [released, setReleased] = useState(view.released);
  const [extendDays, setExtendDays] = useState('7');
  const [admitUnits, setAdmitUnits] = useState('');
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
    // Release and delivery can move at any time: launches slip.
    ...(released !== view.released ? { released } : {}),
    ...(!released && release !== releaseWas ? { releaseAt: release ? monthIso(release) : null } : {}),
    // The number and the date are settled once it is going ahead.
    ...(ahead ? {} : {
      ...(Number(threshold) !== view.fillThreshold ? { fillThreshold: Number(threshold) } : {}),
      ...(Number(days) !== Math.max(1, daysUntil(view.cutoffAt)) ? { cutoffAt: isoInDays(days) } : {}),
    }),
  }));
  const cancel = async () => {
    const sure = await confirm({
      title: 'Call off this pre-order?',
      body: 'Everybody in it is told, and every booking is refunded.',
      action: 'Call it off',
      danger: true,
    });
    if (sure) void run(() => api.decidePreOrder(listingId, { action: 'cancel' }));
  };
  const proceed = () => run(() => api.decidePreOrder(listingId, { action: 'proceed' }));
  const extend = () => run(() => api.decidePreOrder(listingId, { action: 'extend', cutoffAt: isoInDays(extendDays) }));

  return (
    <div className="pocard__run stack" style={{ gap: 10 }}>
      {dialog}
      <b className="pocard__eyebrow"><Svg name="users" size={13} /> Your pre-order</b>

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

      {ahead && (
        <div className="stack" style={{ gap: 8 }}>
          {view.whenFull === 'waitlist' && (
            view.waitlistCount > 0 ? (
              <>
                <span>{view.waitlistCount} waiting for a place. Admit them and each has a day to book.</span>
                <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <button className="btn" disabled={busy}
                    onClick={() => void run(() => api.decidePreOrder(listingId, { action: 'admit' }))}>
                    Admit all {view.waitlistCount}
                  </button>
                  <span className="row" style={{ gap: 6 }}>
                    <input type="number" inputMode="decimal" min="1" max={view.waitlistCount} value={admitUnits} placeholder="n"
                      aria-label="How many to admit" onChange={(e) => setAdmitUnits(e.target.value)} style={{ width: 64 }} />
                    <button className="btn btn--ghost" disabled={busy || !(Number(admitUnits) >= 1)}
                      onClick={() => void run(() => api.decidePreOrder(listingId, { action: 'admit', units: Number(admitUnits) }))}>
                      Admit
                    </button>
                  </span>
                  <button className="btn btn--ghost" disabled={busy}
                    onClick={() => void run(() => api.decidePreOrder(listingId, { action: 'dismiss' }))}>
                    Let them go
                  </button>
                </div>
              </>
            ) : <span className="faint">Nobody is on the waitlist.</span>
          )}
          <div className="row">
            <button className="btn btn--ghost" onClick={cancel} disabled={busy}>Call it off and refund</button>
          </div>
        </div>
      )}

      {editing ? (
        <div className="stack" style={{ gap: 8 }}>
          <div className="field-row">
            <label className="field">
              <span>Bookings needed</span>
              <input type="number" inputMode="decimal" min="2" value={threshold} disabled={ahead} onChange={(e) => setThreshold(e.target.value)} />
            </label>
            <label className="field">
              <span>Bookings close in (days)</span>
              <input type="number" inputMode="decimal" min="1" max="365" value={days} disabled={ahead} onChange={(e) => setDays(e.target.value)} />
            </label>
          </div>
          <ReleaseFields release={release} onRelease={setRelease} released={released} onReleased={setReleased} />
          <div className="field-row">
            <PreOrderRules whenShort={whenShort} onWhenShort={setWhenShort} whenFull={whenFull} onWhenFull={setWhenFull} />
          </div>
          {ahead && <span className="faint">It is going ahead, so the number and the date are settled.</span>}
          <div className="row" style={{ gap: 8 }}>
            <button className="btn" onClick={() => void save()} disabled={busy}>Save</button>
            <button className="btn btn--ghost" onClick={() => setEditing(false)} disabled={busy}>Cancel</button>
          </div>
        </div>
      ) : (
        <>
          <div className="pocard__rules">
            <span className="pocard__rule"><small>If it falls short</small>{SHORT_RULE_LABELS[view.whenShort]}</span>
            <span className="pocard__rule"><small>If it fills up</small>{FULL_RULE_LABELS[view.whenFull]}</span>
          </div>
          <div className="pocard__actions">
            {(view.state === 'open' || view.state === 'nearly') && view.committed > 0 && (
              <button className="btn btn--sm" onClick={() => void proceed()} disabled={busy}>
                Go ahead now with {view.committed}
              </button>
            )}
            <button className="btn btn--ghost btn--sm" onClick={() => setEditing(true)} disabled={busy}>
              <Svg name="edit" size={14} /> Edit pre-order
            </button>
            {(view.state === 'open' || view.state === 'nearly') && (
              <button className="btn btn--sm pocard__stop" onClick={cancel} disabled={busy}>
                <Svg name="ban" size={14} /> Call it off
              </button>
            )}
          </div>
        </>
      )}

      {problem && <p className="notice notice--error">{problem}</p>}
    </div>
  );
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
 * Who is in, and who is only counted.
 *
 * Naming is opt in and off by default. Being one of twenty is a fact about a
 * group; being named tells strangers what you buy and roughly what you spend,
 * and which of those somebody is comfortable with is not a decision to make on
 * their behalf by displaying it.
 */
function Roster({ roster }: { roster: PreOrderRoster }) {
  if (roster.people.length === 0 && roster.unlisted === 0) {
    return <p className="faint">Nobody yet. Whoever goes first gets the bar off zero.</p>;
  }

  return (
    <div className="roster">
      {roster.people.map((person, index) => (
        <div key={`${person.ref.name}-${index}`} className="roster__row">
          <Avatar name={person.ref.name} size={30} />
          <div className="roster__who">
            <PersonLink party={person.ref} className="roster__name" />
            <span className="faint">
              {person.booked ? 'Booked' : 'In if it fills'} · {person.units}{' '}
              {person.units === 1 ? 'unit' : 'units'} · {timeAgo(person.joinedAt)}
            </span>
          </div>
          {/* Three states, not two: an order exists, the money arrived, or
              neither yet. Calling an unpaid order "Paid" would tell the other
              nineteen people something false about how safe this is. */}
          <span className={`badge${person.paid ? ' badge--ok' : ''}`}>
            {person.paid ? 'Paid' : person.booked ? 'Booked' : 'Pledged'}
          </span>
        </div>
      ))}
      {roster.unlisted > 0 && (
        <div className="roster__row">
          <span className="roster__quiet">{roster.unlisted}</span>
          <div className="roster__who">
            <span className="roster__name muted">
              {roster.unlisted} {roster.unlisted === 1 ? 'other' : 'others'}, not listed
            </span>
            <span className="faint">They chose to be counted rather than named</span>
          </div>
        </div>
      )}
    </div>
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
  const joined = pre ? Math.min(pre.fillThreshold, pre.filledCount + (pre.pledgedCount ?? 0)) : 0;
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
function RestockButton({ listingId, initial, lock }: {
  listingId: string;
  initial: { on: boolean; count: number };
  lock: string;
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
        🔔 {state.on ? 'We will tell you when it is back' : 'Tell me when it is back'}
      </button>
      {state.count > 0 && (
        <small className="faint">{state.count === 1 ? '1 person is' : `${state.count} people are`} waiting for it</small>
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
          <input type="number" inputMode="numeric" min="1" value={rupees} autoFocus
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
