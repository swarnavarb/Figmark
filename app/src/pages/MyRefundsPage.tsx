import { refundPending } from '@shared/studio-refund';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { REFUND_ORIGIN_LABELS } from '@shared/payments';
import { OfferRefundChoice } from '../components/OfferRefundChoice';
import { AFFILIATE_STATUS_LABELS } from '@shared/affiliate';
import { ApiRequestError, api, type AffiliateEarning, type MyRefund } from '../api';
import { GIFT_METHOD_LABELS, type StoreGift } from '@shared/billing';
import { ReversalDetailsForm } from '../components/ReversalDetailsForm';
import { EmptyState, ErrorNotice, PageError } from '../components/ui';
import { formatDateOrdinal, formatMoney } from '../format';
import { PageLoading, useToast } from '../components/Feedback';
import { SkelRows, SkelTiles } from '../components/PageSkeletons';
import { LoyaltyTab, WalletStores, WalletSkeleton } from './WalletStores';
import '../styles/MyRefundsPage.css';

/**
 * My wallet - the money owed to this person: refunds from shops they bought
 * from, and commission their affiliate links earned.
 *
 * Refunds are the buyer's side of every refund owed to them.
 *
 * What each one is for, how much has come back and when, what is still
 * owed, and - first, because it is the one thing waiting on them - any
 * refund the seller says they sent, with the two buttons to answer it.
 */
export function MyRefundsPage() {
  const toast = useToast();
  const [refunds, setRefunds] = useState<MyRefund[] | null>(null);
  const [requests, setRequests] = useState<{ orderId: string; itemName: string; sellerName: string; requestedAt: string }[]>([]);
  const [studio, setStudio] = useState<Awaited<ReturnType<typeof api.myRefunds>>['studioRefunds']>([]);
  const [hasDetails, setHasDetails] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // In the URL, so a notification asking for reversal details lands on that tab.
  const [params, setParams] = useSearchParams();
  const asked = params.get('tab');
  const tab = asked === 'details' ? 'details' : asked === 'earnings' ? 'earnings' : asked === 'gifts' ? 'gifts'
    : asked === 'loyalty' ? 'loyalty' : asked === 'refunds' ? 'refunds' : 'stores';

  const load = useCallback(async () => {
    try {
      const result = await api.myRefunds();
      setRefunds(result.refunds);
      setStudio(result.studioRefunds);
      setRequests(result.detailsRequests);
      setHasDetails(result.hasDetails);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load your refunds.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // A link to a tab further along the row (reversal details is the last)
  // brings it into view, so the page plainly says which one it opened on.
  const tabRow = useRef<HTMLDivElement>(null);
  useEffect(() => {
    tabRow.current?.querySelector('.tab.is-on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [tab]);

  async function answer(refund: MyRefund, received: boolean) {
    const key = `${refund.creditId}:${received}`;
    setBusy(key);
    setError(null);
    try {
      await api.ackCreditRefund(refund.orderId, received, refund.creditId);
      await load();
      toast('Thanks - noted.');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not send.');
    } finally {
      setBusy(null);
    }
  }

  async function confirmDetails(orderId: string) {
    setBusy(`confirm:${orderId}`);
    setError(null);
    try {
      await api.confirmReversalDetails(orderId);
      await load();
      toast('Refund details confirmed.');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not send.');
    } finally {
      setBusy(null);
    }
  }

  /* A seller waiting on this buyer before they can refund - on both tabs,
     because either is where they might be when they need to answer it. */
  const asks = requests.map((ask) => (
    <div key={ask.orderId} className="claimcard__ask">
      <p style={{ margin: 0 }}>
        💳 <b>{ask.sellerName}</b> asked you to {hasDetails ? 'confirm' : 'add'} your payment reversal details
        so they can refund you for <b>{ask.itemName}</b>.
      </p>
      <span className="row" style={{ flexWrap: 'wrap' }}>
        {hasDetails && (
          <button type="button" className="btn btn--ok" disabled={busy !== null}
            onClick={() => void confirmDetails(ask.orderId)}>
            {busy === `confirm:${ask.orderId}` ? 'Sending…' : '✅ They are up to date'}
          </button>
        )}
        {tab !== 'details' && (
          <button type="button" className="btn btn--ghost" onClick={() => setParams({ tab: 'details' }, { replace: true })}>
            ✏️ {hasDetails ? 'Update them' : 'Add them'}
          </button>
        )}
      </span>
    </div>
  ));

  const tab_ = (id: string, label: string) => (
    <button type="button" className={`tab${tab === id ? ' is-on' : ''}`}
      onClick={() => setParams(id === 'stores' ? {} : { tab: id }, { replace: true })}>{label}</button>
  );
  const tabs = (
    <div className="tabs" ref={tabRow}>
      {tab_('stores', 'By store')}
      {tab_('loyalty', 'Loyalty cards')}
      {tab_('refunds', 'Refunds')}
      {tab_('gifts', 'Paid to you')}
      {tab_('earnings', 'Affiliate earnings')}
      {tab_('details', 'Payment reversal details')}
    </div>
  );

  const head = (
    <div className="page__head wallet__head">
      <h1>My wallet</h1>
      <small className="faint">Credit, cashback and refunds - store by store.</small>
    </div>
  );

  if (tab === 'stores') {
    if (error && !refunds) return <PageError message={error} />;
    return (
      <main className="page stack page--top">
        {head}
        {tabs}
        {asks}
        {refunds ? <WalletStores refunds={refunds} /> : <WalletSkeleton />}
      </main>
    );
  }

  if (tab === 'loyalty') {
    return (
      <main className="page stack page--top">
        {head}
        {tabs}
        <LoyaltyTab />
      </main>
    );
  }

  if (tab === 'gifts') {
    return (
      <main className="page stack page--top">
        {head}
        {tabs}
        <GiftsTab />
      </main>
    );
  }

  if (tab === 'earnings') {
    return (
      <main className="page stack page--top">
        {head}
        {tabs}
        <EarningsTab />
      </main>
    );
  }

  if (tab === 'details') {
    return (
      <main className="page stack page--top">
        {head}
        {tabs}
        {asks}
        <ReversalDetailsForm onSaved={load} />
      </main>
    );
  }

  if (error && !refunds) return <PageError message={error} />;
  if (!refunds) return <PageLoading />;

  const currency = refunds[0]?.currency ?? 'INR';
  const fromStudios = studio.filter((row) => row.refund.amountMinor > 0);
  const sumOf = (rows: typeof studio) => rows.reduce((sum, row) => sum + row.refund.amountMinor, 0);
  const owed = refunds.reduce((sum, refund) => sum + refund.leftMinor, 0) + sumOf(fromStudios.filter((row) => refundPending(row.refund)));
  const back = refunds.reduce((sum, refund) => sum + refund.refundedMinor, 0) + sumOf(fromStudios.filter((row) => !refundPending(row.refund)));
  const waiting = refunds.filter((refund) => refund.status === 'refund_pending' || refund.status === 'choosing').length
    + fromStudios.filter((row) => (row.refund.sentAt ? !row.refund.answer : !hasDetails)).length;

  return (
    <main className="page stack page--top">
      {head}
      {tabs}
      {asks}

      <section className="rfhero">
        <div className="rfhero__main">
          <small>Still owed to you</small>
          <b>{formatMoney(owed, currency)}</b>
          <span>{formatMoney(back, currency)} refunded so far · {waiting} waiting on you</span>
        </div>
      </section>

      {error && <ErrorNotice message={error} />}

      {fromStudios.map(({ id, studio: name, title, link, refund }) => (
        <section key={id} className="xcredit">
          <div className="xcredit__head">
            <span className="xcredit__amt">{formatMoney(refund.amountMinor)}</span>
            <span className="xcredit__who">
              <b><Link to={link}>{title}</Link></b>
              <small>from {name} · {formatDateOrdinal(refund.startedAt)}</small>
            </span>
            <span className="xcredit__tags">
              <span className="badge badge--accent">Artist cancelled</span>
              <span className={`badge ${refund.answer === 'received' ? 'badge--ok' : refund.sentAt ? 'badge--warn' : 'badge--purple'}`}>
                {refund.answer === 'received' ? 'Settled' : refund.answer === 'not_received' ? 'Not received' : refund.sentAt ? 'Confirm it arrived' : 'Owed'}
              </span>
            </span>
          </div>
          <p className="faint xcredit__note">“{refund.reason}”</p>
          {refund.sentAt && !refund.answer && <Link className="btn btn--sm" to={link}>Say whether it arrived</Link>}
          {!refund.sentAt && !hasDetails && <button type="button" className="btn btn--sm" onClick={() => setParams({ tab: 'details' }, { replace: true })}>Say where to send it</button>}
        </section>
      ))}

      {refunds.length === 0 && fromStudios.length > 0 ? null : refunds.length === 0 ? (
        <EmptyState title="No refunds">
          When a seller owes you money back - you paid more than the item cost, they cancelled an
          order you had paid for, or they refunded part of one - it shows here.
        </EmptyState>
      ) : refunds.map((refund) => {
        const pending = refund.status === 'refund_pending' && refund.pendingRefund;
        return (
          <section key={refund.creditId} className={`xcredit xcredit--${refund.status}`}>
            <div className="xcredit__head">
              <span className="xcredit__amt">{formatMoney(refund.amountMinor, refund.currency)}</span>
              <span className="xcredit__who">
                <b><Link to={`/order/${refund.orderId}`}>{refund.itemName}</Link></b>
                <small>from {refund.sellerName} · {formatDateOrdinal(refund.createdAt)}</small>
              </span>
              <span className="xcredit__tags">
                <span className="badge badge--accent">{REFUND_ORIGIN_LABELS[refund.origin]}</span>
                <span className={`badge ${pending || refund.status === 'choosing' ? 'badge--warn' : refund.leftMinor === 0 ? 'badge--ok' : 'badge--purple'}`}>
                  {pending ? 'Confirm it arrived' : refund.status === 'choosing' ? 'Your choice'
                    : refund.leftMinor === 0 ? (refund.chosen === 'store_credit' ? 'Store credit' : 'Settled') : `${formatMoney(refund.leftMinor, refund.currency)} owed`}
                </span>
              </span>
            </div>
            {refund.reason && <p className="faint xcredit__note">“{refund.reason}”</p>}
            {refund.status === 'choosing' && (
              <OfferRefundChoice orderId={refund.orderId} creditId={refund.creditId} amountMinor={refund.amountMinor}
                offerMinor={refund.storeCreditOfferMinor} currency={refund.currency} side="buyer" shopName={refund.sellerName}
                onDone={load} />
            )}
            {refund.chosen === 'refund' && refund.status === 'open' && (
              <p className="faint xcredit__note">You chose a refund. {refund.sellerName} sends it, then you confirm it arrived.</p>
            )}
            {refund.status === 'held' && (
              <p className="faint xcredit__note">The seller is keeping this as credit towards your next order with them.</p>
            )}

            {pending && refund.pendingRefund && (
              <div className="claimcard__ask">
                <p style={{ margin: 0 }}>
                  {refund.sellerName} says they refunded <b>{formatMoney(refund.pendingRefund.amountMinor, refund.currency)}</b>
                  {refund.pendingRefund.reference ? ` (reference ${refund.pendingRefund.reference})` : ''}. Did it reach you?
                  {refund.pendingRefund.screenshotUrl && (
                    <> <a href={refund.pendingRefund.screenshotUrl} target="_blank" rel="noopener noreferrer"
                      className="claimcard__link">📎 See their screenshot</a></>
                  )}
                </p>
                <span className="row" style={{ flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn--ok" disabled={busy !== null}
                    onClick={() => void answer(refund, true)}>
                    {busy === `${refund.creditId}:true` ? 'Sending…' : '✅ Received'}
                  </button>
                  <button type="button" className="btn btn--danger" disabled={busy !== null}
                    onClick={() => void answer(refund, false)}>
                    {busy === `${refund.creditId}:false` ? 'Sending…' : '❌ Not received'}
                  </button>
                </span>
              </div>
            )}

            {(refund.log.length > 0 || refund.applications.length > 0) && (
              <ul className="rfhist">
                {refund.log.map((entry) => (
                  <li key={entry.id} className={`rfhist__row rfhist__row--${entry.status}`}>
                    <span className="rfhist__icon" aria-hidden="true">{entry.storeCreditMinor ? '🎁' : '↩️'}</span>
                    <span className="rfhist__body">
                      <b>{entry.storeCreditMinor ? `Taken as ${formatMoney(entry.storeCreditMinor, refund.currency)} store credit` : 'Refund sent'}</b>
                      <small>
                        {formatDateOrdinal(entry.sentAt)}{entry.reference ? ` · ref ${entry.reference}` : ''}
                        {entry.screenshotUrl && (
                          <> · <a href={entry.screenshotUrl} target="_blank" rel="noopener noreferrer">📎 screenshot</a></>
                        )}
                      </small>
                    </span>
                    <span className="rfhist__side">
                      <b>{formatMoney(entry.amountMinor, refund.currency)}</b>
                      <span className={`badge ${entry.status === 'received' ? 'badge--ok' : entry.status === 'awaiting' ? 'badge--warn' : 'badge--danger'}`}>
                        {entry.status === 'received' ? 'Received' : entry.status === 'awaiting' ? 'Awaiting you' : 'Not received'}
                      </span>
                    </span>
                  </li>
                ))}
                {refund.applications.map((moved) => (
                  <li key={`${moved.orderId}-${moved.at}`} className="rfhist__row rfhist__row--moved">
                    <span className="rfhist__icon" aria-hidden="true">➡️</span>
                    <span className="rfhist__body">
                      <b>Put towards {moved.itemName}</b>
                      <small>{formatDateOrdinal(moved.at)}</small>
                    </span>
                    <span className="rfhist__side">
                      <b>{formatMoney(moved.amountMinor, refund.currency)}</b>
                      <span className="badge badge--aqua">Moved</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </main>
  );
}

/**
 * What this person's affiliate links have earned.
 *
 * Pending until the item is delivered, because a sale that falls through
 * owes nothing; then earned, until the shop marks it paid.
 */
function EarningsTab() {
  const [earnings, setEarnings] = useState<AffiliateEarning[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void api.myAffiliate()
      .then((result) => !cancelled && setEarnings(result.earnings))
      .catch((err) => !cancelled && setError(err instanceof ApiRequestError ? err.message : 'Could not load your earnings.'));
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <ErrorNotice message={error} />;
  if (!earnings) return <div className="stack"><SkelTiles n={3} /><SkelRows n={3} /></div>;

  const currency = earnings[0]?.currency ?? 'INR';
  const sum = (status: AffiliateEarning['status']) => earnings
    .filter((entry) => entry.status === status).reduce((total, entry) => total + entry.commissionMinor, 0);

  return (
    <>
      <section className="rfhero">
        <div className="rfhero__main">
          <small>Earned, waiting to be paid</small>
          <b>{formatMoney(sum('earned'), currency)}</b>
          <span>
            {formatMoney(sum('pending'), currency)} pending delivery · {formatMoney(sum('paid'), currency)} paid out so far
          </span>
        </div>
      </section>

      {earnings.length === 0 ? (
        <EmptyState title="No affiliate earnings yet">
          Items with a 💸 Earn tag pay a commission. Open one, tap “Share &amp; earn” and send your link: when somebody
          buys through it, your share shows here.
        </EmptyState>
      ) : earnings.map((entry) => (
        <div key={entry.orderId} className={`earnrow earnrow--${entry.status}`}>
          <span className="earnrow__what">
            <b><Link to={`/listing/${entry.listingId}`}>{entry.itemName}</Link></b>
            <small>
              {formatMoney(entry.unitMinor, entry.currency)}{entry.quantity > 1 ? ` × ${entry.quantity}` : ''} on a {formatMoney(entry.saleMinor, entry.currency)} sale · from {entry.sellerName}
              {entry.placedAt ? ` · ${formatDateOrdinal(entry.placedAt)}` : ''}
              {entry.paidAt ? ` · paid ${formatDateOrdinal(entry.paidAt)}${entry.paidReference ? ` (ref ${entry.paidReference})` : ''}` : ''}
            </small>
          </span>
          <span className="earnrow__side">
            <b>{formatMoney(entry.commissionMinor, entry.currency)}</b>
            <span className={`badge ${entry.status === 'earned' ? 'badge--lime' : entry.status === 'paid' ? 'badge--ok'
              : entry.status === 'void' ? 'badge--danger' : 'badge--warn'}`}>
              {AFFILIATE_STATUS_LABELS[entry.status]}
            </span>
          </span>
        </div>
      ))}
    </>
  );
}

/**
 * Money a shop, a forwarder or an artist sent this person, or credited them -
 * a refund, a goodwill gesture. A direct payment waits on them saying it
 * arrived; the store hears either way.
 */
function GiftsTab() {
  const [gifts, setGifts] = useState<StoreGift[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => api.giftsReceived().then((body) => setGifts(body.gifts))
    .catch((err) => setError(err instanceof ApiRequestError ? err.message : 'Could not load this.')), []);
  useEffect(() => { void load(); }, [load]);

  async function answer(id: string, arrived: boolean) {
    setBusy(id);
    try {
      await api.answerGift(id, arrived);
      await load();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not go through.');
    } finally {
      setBusy(null);
    }
  }

  if (error && !gifts) return <ErrorNotice message={error} />;
  if (!gifts) return <SkelRows n={3} />;
  if (gifts.length === 0) {
    return <EmptyState icon="🎁" title="Nothing from stores yet">When a shop, a forwarder or an artist pays you back or gives you credit, it shows here.</EmptyState>;
  }
  return (
    <div className="stack">
      {error && <ErrorNotice message={error} />}
      {gifts.map((gift) => (
        <article key={gift.id} className="card card--pad stack" style={{ gap: 6 }}>
          <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
            <b>{gift.storeName}</b>
            <b>{formatMoney(gift.amountMinor)}</b>
          </div>
          <span className="muted">{gift.reason}</span>
          <small className="faint">
            {GIFT_METHOD_LABELS[gift.method]}{gift.reference ? ` · ref ${gift.reference}` : ''}{gift.gatewayRef ? ` · ${gift.gatewayRef}` : ''} · {formatDateOrdinal(gift.at)}
          </small>
          {gift.method === 'credit' && <span className="badge badge--ok" style={{ justifySelf: 'start' }}>Store credit - comes off your next order there</span>}
          {gift.method === 'direct' && gift.status !== 'received' && (
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn--sm" disabled={busy !== null} onClick={() => void answer(gift.id, true)}>✅ It arrived</button>
              {gift.status !== 'not_received' && (
                <button type="button" className="btn btn--ghost btn--sm" disabled={busy !== null} onClick={() => void answer(gift.id, false)}>Not yet</button>
              )}
              {gift.status === 'not_received' && <span className="badge badge--danger">You said it has not arrived</span>}
            </div>
          )}
          {gift.status === 'received' && gift.method !== 'credit' && <span className="badge badge--ok" style={{ justifySelf: 'start' }}>Received</span>}
        </article>
      ))}
    </div>
  );
}
