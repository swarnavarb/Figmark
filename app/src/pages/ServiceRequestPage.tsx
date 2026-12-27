import { CreditChip } from '../components/Billing';
import { useCallback, useEffect, useState } from 'react';
import { REVIEWED_EVENT } from '../components/PendingReviewsPrompt';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import type { StoreKind } from '@shared/service-stores';
import { PARCEL_AUTO_DELIVER_DAYS, parcelClosesAt, requestPartsMinor, statusLabel } from '@shared/service-work';
import { ApiRequestError, api, type RequestView, type TeamRow } from '../api';
import { BackLink } from '../components/ScrollManager';
import { EmptyState, Icon } from '../components/ui';
import { formatMoney, timeAgo } from '../format';
import { Picture, StoreMark } from '../components/StoreKit';
import { accentStyle } from '../components/storeAccent';
import { AnswerList, BillCard, PriceRows, RequestActions, RequestBadge, RequestLog, RequestProgress, Stars, WarehouseCards, awbOf, priceWord } from '../components/ServiceWorkKit';
import { PageLoading } from '../components/Feedback';
import { PayWays } from '../components/PayWays';
import { ReviewPhotoStrip } from '../components/ReviewPhotos';
import { ReviewWhen } from '../components/ReviewKind';
import '../styles/ServiceRequestPage.css';

type Loaded = RequestView & { store: { name: string; slug: string; accent: string | null; logoUrl: string | null }; team: TeamRow[] };

/**
 * One request, followed by the customer who sent it - or a payment link
 * somebody was sent, opened by whoever has it.
 *
 * It says, at every step, the one thing to do next: wait for a quote, accept
 * it, pay and say so, send the parcel to this address, rate it. The team's
 * side of the same request is the store dashboard.
 */
export function ServiceRequestPage() {
  const { kind, ownerId, id } = useParams<{ kind: string; ownerId: string; id: string }>();
  const [params] = useSearchParams();
  const [view, setView] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setView(await api.serviceRequest(kind as StoreKind, ownerId ?? '', id ?? ''));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load that request.');
    }
  }, [kind, ownerId, id]);
  useEffect(() => { void load(); }, [load]);
  // Rated from the pending-reviews popup: show it here too.
  useEffect(() => {
    const onRated = () => { void load(); };
    window.addEventListener(REVIEWED_EVENT, onRated);
    return () => window.removeEventListener(REVIEWED_EVENT, onRated);
  }, [load]);

  if (error && !view) return <main className="page"><BackLink to="/services/mine" title="Requests" /><EmptyState icon="◌" title="Not found">{error}</EmptyState></main>;
  if (!view) return <PageLoading />;
  const { request, store } = view;
  const status = statusLabel(request);
  const arrival = request.billing === 'arrival';
  const payable = arrival ? request.status === 'billed' || view.coverDue > 0 : request.status === 'accepted';
  const payAmount = arrival && request.status !== 'billed' ? view.coverDue : view.left;
  const isLink = request.origin === 'link';
  const next = view.side === 'store' ? storeStep(view) : nextStep(view);

  return (
    <main className="page srq-page" style={accentStyle(store.accent)}>
      <CreditChip storeId={`${request.kind}:${request.ownerId}`} />
      <BackLink to="/services/mine">{request.kind === 'forwarder' ? (awbOf(request) ? `AWB ${awbOf(request)}` : 'Shipping request') : request.number}</BackLink>
      {params.get('sent') && request.status === 'submitted' && (
        <p className="srq-sent"><Icon name="check" size={15} /> Sent. Everyone on {store.name}’s team has been told — you will hear here when they quote.</p>
      )}
      {params.get('sent') && request.status === 'booked' && (
        <p className="srq-sent"><Icon name="check" size={15} /> <span>{request.quoteId && request.rate ? `Booked on your custom quote at ${formatMoney(request.rate.ratePerKgMinor)}/kg.` : 'Booked — no quote needed.'} Send your parcel to a warehouse below and add the tracking number (AWB) once it is on its way.</span></p>
      )}
      <section className={`srq-head${request.piece ? ' srq-head--art' : ''}`}>
        {request.piece && <Picture url={request.piece.url} label={request.piece.title} className="srq-art" />}
        <Link to={`/services/${request.kind}/${store.slug}`} className="srq-head__store">
          <StoreMark name={store.name} logoUrl={store.logoUrl} accent={store.accent} size={44} />
          <span><b>{store.name}</b><span className="faint">{request.work === 'piece' ? 'Artwork' : request.work === 'commission' ? 'Custom commission' : isLink ? 'Payment link' : request.kind === 'forwarder' ? 'Shipping request' : 'Commission'}{request.kind === 'forwarder' ? '' : ` · ${request.number}`}</span></span>
        </Link>
        <h1>{isLink ? request.title : request.subject?.label}</h1>
        <div className="srq-head__status"><RequestBadge request={request} /><RequestProgress request={request} /></div>
        <div className="srq-money">
          <span><span className="faint">{priceWord(request) === 'Quote' ? 'Price' : priceWord(request)}</span><b>{formatMoney(view.due)}</b></span>
          {requestPartsMinor(request) > 0 && <span><span className="faint">Left to pay</span><b>{formatMoney(view.left)}</b></span>}
          {request.work === 'piece' && request.status === 'accepted' && !request.payment && request.holdUntil && (
            <span><span className="faint">Reserved until</span><b>{new Date(request.holdUntil).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</b></span>
          )}
          {request.turnaroundDays && <span><span className="faint">Time</span><b>{request.turnaroundDays} days</b></span>}
          {request.chargeableKg && (!arrival || request.bill) ? <span><span className="faint">Billed weight</span><b>{request.chargeableKg} kg</b></span> : null}
          {request.plan && <span><span className="faint">Cover</span><b>{request.plan.name}</b></span>}
        </div>
      </section>

      <div className="srq-layout">
        <div className="stack">
          <section className={`srq-next srq-next--${status.tone}`}>
            <h2>{next.title}</h2>
            {next.body && <p>{next.body}</p>}
            {request.quoteNote && request.status === 'quoted' && <blockquote>“{request.quoteNote}”</blockquote>}
            {request.bill && <BillCard bill={request.bill} />}
            {view.payTo && payable && <PayWays payment={view.payTo} payee={store.name} />}
            {view.payTo && payable && (
              <dl className="srq-pay">
                <div><dt>Amount</dt><dd><b>{formatMoney(payAmount)}</b> · {request.work ? 'order' : arrival && request.status !== 'billed' ? 'cover' : request.bill ? 'bill' : 'quote'}{request.kind === 'forwarder' ? '' : ` ${request.number}`}</dd></div>
              </dl>
            )}
            {view.sendTo.length > 0 && (request.kind === 'forwarder' ? ['submitted', 'quoted', 'accepted', 'paid', 'booked', 'sent_in'] : ['paid']).includes(request.status)
              && !(arrival && request.status === 'paid') && (
              <div className="srq-sendto">
                <span className="faint">{request.kind === 'forwarder' ? `Send your parcel to${view.sendTo.length > 1 ? ' one of these' : ''}` : 'Send your piece to'}</span>
                <WarehouseCards warehouses={view.sendTo} reference={request.kind === 'forwarder' ? null : request.number} />
              </div>
            )}
            {request.inbound?.awb && ['sent_in', 'received'].includes(request.status) && (
              <p className="srq-track"><Icon name="truck" size={15} /> To the warehouse: {request.inbound.courier} <b>{request.inbound.awb}</b></p>
            )}
            {request.awbRepeat && (
              <p className="awb-flag"><Icon name="bolt" size={15} /> This tracking number was used on another parcel before. We have told {store.name} too, so check you typed it right.</p>
            )}
            {view.lot && (
              <section className="srq-lot" aria-label="Where your lot is">
                <span className="srq-lot__top"><Icon name="plane" size={15} /> <b>Travelling in {view.lot.name}</b></span>
                <span className="srq-lot__stage">{view.lot.label}</span>
                {view.lot.tracking && <span className="faint">{[view.lot.tracking.courier, view.lot.tracking.awb].filter(Boolean).join(' · ')}</span>}
              </section>
            )}
            {request.tracking && <p className="srq-track"><Icon name="truck" size={15} /> {request.tracking.courier} <b>{request.tracking.awb}</b></p>}
            <RequestActions view={view} onChanged={(changed) => setView({ ...view, ...changed })} />
            {request.review && <p className="srq-rated"><Stars value={request.review.stars} /> {request.review.text} <span className="faint"><ReviewWhen kind={request.kind}>{timeAgo(request.review.at)}</ReviewWhen></span></p>}
            {request.review && <ReviewPhotoStrip photos={request.review.photoUrls} about={request.storeName} />}
            {request.customerReview && <p className="srq-rated"><Stars value={request.customerReview.stars} /> {view.side === 'store' ? 'You rated them' : `${request.storeName} rated you`}{request.customerReview.text ? `: ${request.customerReview.text}` : ''} <span className="faint"><ReviewWhen kind="profile">{timeAgo(request.customerReview.at)}</ReviewWhen></span></p>}
          </section>

          {isLink && request.description && <section className="srq-sec"><h2>What it is for</h2><p className="srq-text">{request.description}</p></section>}
          {(request.fields.length > 0 || request.external || (request.addons?.length ?? 0) > 0) && (
            <section className="srq-sec">
              <h2>{view.side === 'store' ? 'What they sent' : 'What you sent'}</h2>
              {request.option && <p className="faint">Price picked: {request.option.name}</p>}
              {request.external && <p className="faint">Details went in on {store.name}’s own form.</p>}
              <AnswerList fields={request.fields} answers={request.answers} />
              {(request.addons?.length ?? 0) > 0 && (
                <PriceRows rows={request.addons!.map((row) => ({ id: row.id, name: row.name, price: row.priceMinor ? formatMoney(row.priceMinor) : 'Free' }))} />
              )}
            </section>
          )}
        </div>
        <aside className="stack">
          <section className="srq-sec">
            <h2>Tracking</h2>
            <RequestLog request={request} side={view.side} />
          </section>
          <Link to={request.kind === 'artist' ? `/services/artist/${store.slug}#channel` : `/services/${request.kind}/${store.slug}?tab=channel`} className="btn btn--ghost"><Icon name="forum" size={14} /> {store.name}’s channel</Link>
        </aside>
      </div>
    </main>
  );
}

/** What happens to money paid for cover on a request that was called off. */
function coverBack(request: RequestView['request'], side: 'store' | 'customer'): string | undefined {
  const paid = request.coverPayment;
  if (!paid) return undefined;
  const amount = formatMoney(paid.amountMinor);
  if (paid.returnedAt) return `${amount} for the cover was sent back${paid.returnedReference ? ` (ref ${paid.returnedReference})` : ''}.`;
  if (paid.confirmedAt) return side === 'store' ? undefined : `${request.storeName} owes you ${amount} back for the cover. You are told here once they send it.`;
  return side === 'store' ? `They say they paid ${amount} for the cover. Check whether it arrived.` : `You said you paid ${amount} for the cover. They are checking whether it arrived; if it did, it comes back to you.`;
}

/** Who called an artist's order off, and what they said. */
function calledOff(request: RequestView['request'], side: 'store' | 'customer'): { title: string; body?: string } {
  const last = [...request.history].reverse().find((row) => row.status === 'cancelled');
  if (last?.by === 'system') return { title: 'Not paid in time', body: 'It went back on sale.' };
  if (last && last.by === request.customerId) return { title: side === 'customer' ? 'You withdrew this' : 'The customer withdrew this' };
  const why = last?.note.split(' — ').slice(1).join(' — ');
  return { title: side === 'customer' ? 'The artist cancelled this order' : 'You cancelled this order', body: why || undefined };
}

/** The same moments as `nextStep`, told to the store's own team. */
function storeStep(view: RequestView): { title: string; body?: string } {
  const { request } = view;
  const who = request.customerName || 'The customer';
  const claimed = request.payment && !request.payment.confirmedAt;
  const says = claimed
    ? `${who} says they paid ${formatMoney(request.payment!.amountMinor)}${request.payment!.reference ? ` (ref ${request.payment!.reference})` : ''}. Check your account, then confirm it.` : '';
  const parcel = request.kind === 'forwarder';
  switch (request.status) {
    case 'submitted': return { title: 'New request - send a quote', body: `Check what ${who} sent, then reply with your price.` };
    case 'quoted': return { title: 'Waiting for the customer to accept', body: `${formatMoney(view.due)}${request.turnaroundDays ? ` · about ${request.turnaroundDays} days` : ''}.` };
    case 'accepted': return claimed
      ? { title: 'The customer says they paid', body: says }
      : { title: 'Accepted - waiting for the payment', body: `${formatMoney(view.left)} to come. You are told when they say they sent it.` };
    case 'booked': return { title: 'Booked - waiting for the parcel', body: 'The customer sends it to your warehouse and adds the tracking number.' };
    case 'sent_in': return { title: 'On its way to your warehouse', body: 'Mark it received when it arrives.' };
    case 'received': return { title: parcel ? 'At your warehouse' : 'Arrived at your studio', body: parcel ? undefined : 'Start on it when you are ready.' };
    case 'paid': return request.work
      ? request.work === 'commission' ? { title: 'Paid - ready to start', body: 'Mark it started when you begin, so the customer can follow along.' } : { title: 'Paid - pack and send it', body: 'Add the courier and tracking number when it goes.' }
      : request.billing === 'arrival' ? { title: 'Paid - send it to the customer', body: 'Add the courier and tracking number when it goes.' }
      : { title: 'Paid - waiting for the customer to send it in' };
    case 'in_progress': return parcel ? { title: 'In transit' } : { title: 'You are working on it', body: request.turnaroundDays ? `You said about ${request.turnaroundDays} days in all.` : undefined };
    case 'arrived': return { title: 'Received in India - weigh it and send the bill' };
    case 'billed': return claimed ? { title: 'The customer says they paid', body: says } : { title: 'Bill sent - waiting for the payment', body: `${formatMoney(view.left)} to come.` };
    case 'shipped': return { title: request.storeDeliveredAt ? 'You said it was delivered' : 'Sent to the customer', body: 'Waiting for them to say it reached them.' };
    case 'delivered': return { title: 'Done - it reached the customer' };
    case 'declined': return { title: 'You turned this one down', body: coverBack(request, 'store') };
    case 'cancelled': return request.kind === 'artist' ? calledOff(request, 'store') : { title: 'Cancelled', body: coverBack(request, 'store') };
    default: return { title: statusLabel(request).label };
  }
}

/** The one thing the customer should do, or wait for, now. */
function nextStep(view: RequestView): { title: string; body?: string } {
  const { request } = view;
  const goods = request.kind === 'forwarder' ? 'parcel' : 'piece';
  if (request.work) {
    const made = request.work === 'commission';
    const claimed = request.payment && !request.payment.confirmedAt;
    switch (request.status) {
      case 'quoted': return { title: made ? 'Your commission is ready to start' : 'Ready to buy', body: `${formatMoney(view.due)}${request.turnaroundDays ? ` · about ${request.turnaroundDays} days to make` : ''}. Accept, then pay the artist direct — every step is tracked here.` };
      case 'accepted': return claimed
        ? { title: 'Payment sent — waiting for the artist to confirm', body: `You said you paid ${formatMoney(request.payment!.amountMinor)}${request.payment!.reference ? ` (ref ${request.payment!.reference})` : ''}.` }
        : { title: made ? 'Pay to start your commission' : 'Reserved for you — pay to make it yours', body: `Pay ${formatMoney(view.left)} to the details below, attach the screenshot and add where it should be delivered.${made ? '' : ' Nobody else can buy it while you pay.'} Changed your mind? Only the artist can cancel it, so message them.` };
      case 'paid': return made ? { title: 'Paid — you are in the queue', body: 'The artist starts on it next. You will see each step here.' } : { title: 'Paid — being packed', body: 'The artist packs it and sends you the tracking number.' };
      case 'in_progress': return { title: 'Being made', body: `The artist is working on it${request.turnaroundDays ? ` — about ${request.turnaroundDays} days in all` : ''}. Questions? Ask them in chat.` };
      // The buttons below say what to tap and when it closes by itself.
      case 'shipped': return { title: request.storeDeliveredAt ? `${request.storeName} says it was delivered — did you get it?` : 'Shipped to you' };
      case 'delivered': return request.review ? { title: 'It is yours — thank you for rating it' } : { title: 'It is yours. How was it?', body: 'Your rating is what this studio’s level is made of.' };
      case 'declined': return { title: made ? 'The artist withdrew this link' : 'The artist released this piece' };
      default: break;
    }
  }
  if (request.billing === 'arrival') {
    const cover = view.coverDue > 0 ? ` Pay ${formatMoney(view.coverDue)} for the cover first.` : request.coverPayment && !request.coverPayment.confirmedAt ? ' Cover payment sent — they will confirm it.' : '';
    switch (request.status) {
      case 'booked': return { title: 'Send your parcel to the warehouse', body: `Send it to the address below, then add the courier and tracking number (AWB) so they can spot it. You pay once it is weighed at the destination.${cover}` };
      case 'sent_in': return { title: 'On its way to the warehouse', body: `They will tell you when it arrives.${cover}` };
      case 'received': return { title: 'At the origin warehouse', body: `It flies out with the next batch.${cover}` };
      case 'in_progress': if (request.lotId && request.lotArrivedAt) {
        return { title: 'Landed in India', body: 'They unpack the shipment next, then weigh your parcel and send you the bill with a photo of the scale.' };
      }
        return { title: 'In transit', body: 'They mark it received when it lands, then weigh it and send you the bill with a photo of the scale.' };
      case 'arrived': return { title: 'Received in India', body: 'They are weighing it now and will send you the bill with a photo of the scale.' };
      case 'billed': return request.payment && !request.payment.confirmedAt
        ? { title: 'Payment sent — waiting for them to confirm', body: `You said you paid ${formatMoney(request.payment.amountMinor)}${request.payment.reference ? ` (ref ${request.payment.reference})` : ''}.` }
        : { title: `Arrived — pay ${formatMoney(view.left)} to get it delivered`, body: 'Check the weight, the photo and where it is delivered below — change the address now if it needs to go somewhere else. Questions? Ask in their channel before paying.' };
      case 'paid': if (view.actions.includes('address')) {
        return { title: 'Nothing to pay — where should it go?', body: 'Add the delivery address below so they can send it.' };
      }
        return { title: request.payment?.amountMinor === 0 ? 'Nothing to pay — delivering soon' : 'Paid — delivering soon', body: 'They hand it to a courier next and send you the tracking number.' };
      case 'shipped': {
        const closes = parcelClosesAt(request);
        const on = closes ? new Date(closes).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '';
        return {
          title: request.storeDeliveredAt ? `${request.storeName} says it was delivered — did you get it?` : 'Package dispatched',
          body: `Tap "I received it" once it reaches you and it closes straight away. Not there yet? Tap "Not received yet" to keep it open longer. If you say nothing it closes by itself on ${on} (${PARCEL_AUTO_DELIVER_DAYS + (request.closeExtraDays ?? 0)} days after dispatch) - unless you raise a dispute below before then.`,
        };
      }
      default: break;
    }
  }
  switch (request.status) {
    case 'submitted': return { title: 'Waiting for a quote', body: 'The team checks your details and replies with the final price.' };
    case 'quoted': return { title: request.customerId ? 'Your quote is ready' : 'Pay for this', body: `${formatMoney(view.due)}${request.turnaroundDays ? ` · about ${request.turnaroundDays} days` : ''}. Accept to go ahead.` };
    case 'accepted': return request.payment && !request.payment.confirmedAt
      ? { title: 'Payment sent — waiting for them to confirm', body: `You said you paid ${formatMoney(request.payment.amountMinor)}${request.payment.reference ? ` (ref ${request.payment.reference})` : ''}.` }
      : { title: 'Pay them direct', body: view.payTo ? 'Pay to the details below, then tell them with the reference.' : 'They will send payment details in their channel or by message.' };
    case 'paid': return { title: `Send your ${goods}`, body: request.kind === 'forwarder' ? 'Send it with the tracking number (AWB) on the parcel.' : `Pack it well and put ${request.number} inside the box.` };
    case 'received': return { title: request.kind === 'forwarder' ? 'At the warehouse' : 'Arrived at the studio' };
    case 'in_progress': return { title: request.kind === 'forwarder' ? 'On its way to India' : 'Being worked on' };
    case 'shipped': return { title: 'On its way to you', body: 'Tell them once you have it.' };
    case 'delivered': return request.review ? { title: 'Done — thank you for rating it' } : { title: 'Done. How was it?', body: 'Your rating is what this store’s level is made of.' };
    case 'declined': return { title: 'They could not take this one', body: coverBack(request, 'customer') };
    case 'cancelled': return request.kind === 'artist' ? calledOff(request, 'customer') : { title: 'Cancelled', body: coverBack(request, 'customer') };
    default: return { title: statusLabel(request).label };
  }
}
