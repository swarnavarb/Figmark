import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { FreightLane, MessagePayLink } from '@shared/models';
import { FREIGHT_MODE_LABELS, laneLabel, type FreightMode } from '@shared/service-stores';
import type { PublicPiece } from '@shared/service-work';
import { ApiRequestError, api, type ServiceStoreRole } from '../api';
import { formatMoney } from '../format';
import { ErrorNotice, Icon } from './ui';
import { Spinner } from './Spinner';
import { MoneyInput, Picture } from './StoreKit';
import { JobFee, liveFeeTerms, usePricing } from './Billing';
import { platformFee } from '@shared/billing';
import '../styles/CommissionChat.css';

/**
 * Commissions, in the chat where they are agreed.
 *
 * A customer asks for a piece; the artist answers, and when they have a price
 * presses "Payment link" right in the conversation. The link lands in the
 * chat as a card - title, price, time to make - that opens the same request
 * page a forwarder's parcel has: pay with a screenshot, the artist confirms,
 * makes it, dispatches it with tracking, and the customer closes it.
 */

/**
 * The stores this person may send payment links from: every live studio or
 * forwarder they own or work the jobs in.
 */
export function useMyStores(enabled: boolean): ServiceStoreRole[] {
  const [stores, setStores] = useState<ServiceStoreRole[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let gone = false;
    void api.myServiceStores().then(({ stores: rows }) => {
      if (gone) return;
      setStores(rows.filter((row) => (row.kind === 'artist' || row.kind === 'forwarder') && row.live && row.rights.includes('work')));
    }).catch(() => undefined);
    return () => { gone = true; };
  }, [enabled]);
  return stores;
}

/** A payment link, as it sits in the chat. */
export function PayLinkCard({ payLink, href, mine }: { payLink: MessagePayLink; href: string | null; mine: boolean }) {
  // Only the store's side sees Figmark's commission on the link it sent.
  const pricing = usePricing();
  const fee = mine && pricing ? platformFee(liveFeeTerms(pricing, payLink.kind), { amountMinor: payLink.amountMinor }) : null;
  return (
    <div className={`cpl${mine ? ' cpl--mine' : ''}`}>
      <span className="cpl__top">
        {payLink.pieceUrl ? <Picture url={payLink.pieceUrl} label={payLink.title} className="cpl__art" />
          : <span className="cpl__mark" aria-hidden="true"><Icon name={payLink.kind === 'forwarder' ? 'plane' : 'spark'} size={18} /></span>}
        <span className="cpl__what">
          <small>{payLink.kind === 'artist' ? 'Commission' : `Shipping · ${payLink.storeName}`} · {payLink.number}</small>
          <b>{payLink.title}</b>
          {payLink.description && <span>{payLink.description}</span>}
        </span>
      </span>
      <span className="cpl__facts">
        <span><small>Price</small><b>{formatMoney(payLink.amountMinor)}</b></span>
        {payLink.days ? <span><small>{payLink.kind === 'artist' ? 'Made in' : 'Takes'}</small><b>about {payLink.days} days</b></span> : null}
      </span>
      {fee && (
        <span className="cpl__fee">
          <span>Figmark commission <b>− {formatMoney(fee.totalMinor)}</b></span>
          <span>You keep <b>{formatMoney(Math.max(0, payLink.amountMinor - fee.totalMinor))}</b></span>
        </span>
      )}
      {href && (
        <Link to={href} className="cpl__go">
          {mine ? 'Open the request' : 'View & pay'} <Icon name="right" size={14} />
        </Link>
      )}
      <span className="cpl__note"><Icon name="truck" size={12} /> {payLink.kind === 'artist' ? 'Paid direct · tracked to the door · closes when it arrives' : 'Paid direct · every step tracked · closes when it arrives'}</span>
    </div>
  );
}

/** The customer's first word, prompted: what an artist needs to quote. */
export function CommissionTips({ storeName, onPick }: { storeName: string; onPick: (line: string) => void }) {
  const lines = [
    'Here are my reference photos — ',
    'Size I have in mind: ',
    'My budget is around ₹',
    'I need it by ',
  ];
  return (
    <div className="ccx">
      <span className="ccx__head"><Icon name="spark" size={14} /> <b>Commissioning {storeName}</b></span>
      <span className="ccx__line">Share your idea, references, size and budget. When you agree, they send a payment link right here — and you track it to your door.</span>
      <span className="ccx__chips">
        {lines.map((line) => <button key={line} type="button" onClick={() => onPick(line)}>{line.replace(/ [—₹]?\s*$/, '').replace(/:$/, '')}</button>)}
      </span>
    </div>
  );
}

/**
 * The store's form: what the job is, its price and time, sent into this chat.
 * A studio can base it on a portfolio piece; a forwarder on one of its routes.
 */
export function PayLinkSheet({ stores, customer, customerName, onClose, onSent }: {
  stores: ServiceStoreRole[];
  customer: string;
  customerName: string;
  onClose: () => void;
  onSent: () => void;
}) {
  const [storeKey, setStoreKey] = useState(`${stores[0]!.kind}:${stores[0]!.ownerId}`);
  const store = stores.find((row) => `${row.kind}:${row.ownerId}` === storeKey) ?? stores[0]!;
  const artist = store.kind === 'artist';
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState(0);
  const [days, setDays] = useState('');
  const [basis, setBasis] = useState('');
  const [pieces, setPieces] = useState<PublicPiece[]>([]);
  const [lanes, setLanes] = useState<FreightLane[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setBasis('');
    setPieces([]);
    setLanes([]);
    // What it could be based on: a studio's made-to-order or past pieces, a forwarder's routes.
    void api.storePage(store.kind, store.slug).then((view) => {
      if (store.kind === 'artist') setPieces(view.store.portfolio.filter((piece) => piece.state !== 'ready' && piece.state !== 'reserved'));
      else setLanes(view.store.lanes);
    }).catch(() => undefined);
  }, [store.kind, store.slug]);
  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);

  function pick(id: string) {
    setBasis(id);
    if (artist) {
      const piece = pieces.find((row) => row.id === id);
      if (piece && !title.trim()) setTitle(`Custom piece like “${piece.title || piece.caption}”`);
      if (piece?.priceMinor && !amount) setAmount(piece.priceMinor);
      return;
    }
    const lane = lanes.find((row) => row.id === id);
    if (lane && !title.trim()) setTitle(`${laneLabel(lane)} · ${FREIGHT_MODE_LABELS[lane.mode as FreightMode]?.label ?? lane.mode}`);
    if (lane && !days) setDays(String(lane.transitDaysMax || ''));
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.createPaymentLink(store.kind, store.ownerId, {
        title, description, amountMinor: amount, days: Number(days) || undefined, customer,
        ...(basis ? (artist ? { pieceId: basis } : { subjectId: basis }) : {}),
      });
      onSent();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not send.');
      setBusy(false);
    }
  }

  return (
    <div className="cps" role="dialog" aria-modal="true" aria-label="Send a payment link">
      <button type="button" className="cps__scrim" aria-label="Close" onClick={onClose} />
      <form className="cps__panel" onSubmit={(event) => void send(event)}>
        <div className="cps__head">
          <span><small>{store.name}</small><h2>Payment link for {customerName}</h2></span>
          <button type="button" className="iconbtn" onClick={onClose} aria-label="Close"><Icon name="close" size={16} /></button>
        </div>
        <div className="cps__body">
          {stores.length > 1 && (
            <label className="field"><span>Send it from</span>
              <select value={storeKey} onChange={(e) => setStoreKey(e.target.value)}>
                {stores.map((row) => <option key={`${row.kind}:${row.ownerId}`} value={`${row.kind}:${row.ownerId}`}>{row.name} · {row.kind === 'artist' ? 'studio' : 'forwarder'}</option>)}
              </select></label>
          )}
          <p className="faint">{artist
            ? `It lands in this chat as a card. Only ${customerName} can open it. Once paid, you make it, dispatch it with a tracking number, and they close it when it arrives.`
            : `It lands in this chat as a card. Only ${customerName} can open it. Once paid, they send the parcel to your warehouse and follow it here like any parcel — received, in transit, dispatched — until they say it arrived.`}</p>
          {artist && pieces.length > 0 && (
            <label className="field"><span>Based on a portfolio piece (optional)</span>
              <select value={basis} onChange={(e) => pick(e.target.value)}>
                <option value="">Nothing in particular</option>
                {pieces.map((piece) => <option key={piece.id} value={piece.id}>{piece.title || piece.caption}</option>)}
              </select></label>
          )}
          {!artist && lanes.length > 0 && (
            <label className="field"><span>Route (optional)</span>
              <select value={basis} onChange={(e) => pick(e.target.value)}>
                <option value="">Not one of my routes</option>
                {lanes.map((lane) => <option key={lane.id} value={lane.id}>{laneLabel(lane)} · {FREIGHT_MODE_LABELS[lane.mode as FreightMode]?.label ?? lane.mode}</option>)}
              </select></label>
          )}
          <label className="field"><span>{artist ? 'What you will make' : 'What it is for'}</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120}
              placeholder={artist ? '1/6 custom bust, battle-worn repaint' : 'Sea freight, 3 statue boxes, Guangzhou → Mumbai'} required /></label>
          <label className="field"><span>Details</span>
            <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000}
              placeholder={artist ? 'What is included, finish, how it is packed, shipping.' : 'Weight or boxes it covers, customs, delivery, what is not included.'} /></label>
          <div className="field-row">
            <label className="field"><span>Price</span><MoneyInput label="Price" value={amount} onChange={setAmount} /></label>
            <label className="field"><span>{artist ? 'Days to make' : 'Days door to door'}</span>
              <input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} placeholder={artist ? '21' : '10'} /></label>
          </div>
          <JobFee kind={store.kind} amountMinor={amount} />
          {error && <ErrorNotice message={error} />}
        </div>
        <div className="cps__foot">
          <button type="submit" className="btn" disabled={busy || !title.trim() || !amount}>
            {busy ? <><Spinner size={14} /> Sending…</> : <>Send payment link{amount ? ` · ${formatMoney(amount)}` : ''}</>}
          </button>
        </div>
      </form>
    </div>
  );
}
