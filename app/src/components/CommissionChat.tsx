import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { MessagePayLink } from '@shared/models';
import type { PublicPiece } from '@shared/service-work';
import { ApiRequestError, api, type ServiceStoreRole } from '../api';
import { formatMoney } from '../format';
import { ErrorNotice, Icon } from './ui';
import { Spinner } from './Spinner';
import { MoneyInput, Picture } from './StoreKit';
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

/** The studio this person works for, when they may take commissions in it. */
export function useMyStudio(enabled: boolean): ServiceStoreRole | null {
  const [studio, setStudio] = useState<ServiceStoreRole | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let gone = false;
    void api.myServiceStores().then(({ stores }) => {
      if (gone) return;
      setStudio(stores.find((row) => row.kind === 'artist' && row.live && row.rights.includes('work')) ?? null);
    }).catch(() => undefined);
    return () => { gone = true; };
  }, [enabled]);
  return studio;
}

/** A payment link, as it sits in the chat. */
export function PayLinkCard({ payLink, href, mine }: { payLink: MessagePayLink; href: string | null; mine: boolean }) {
  return (
    <div className={`cpl${mine ? ' cpl--mine' : ''}`}>
      <span className="cpl__top">
        {payLink.pieceUrl ? <Picture url={payLink.pieceUrl} label={payLink.title} className="cpl__art" />
          : <span className="cpl__mark" aria-hidden="true"><Icon name="spark" size={18} /></span>}
        <span className="cpl__what">
          <small>{payLink.kind === 'artist' ? 'Commission' : 'Payment link'} · {payLink.number}</small>
          <b>{payLink.title}</b>
          {payLink.description && <span>{payLink.description}</span>}
        </span>
      </span>
      <span className="cpl__facts">
        <span><small>Price</small><b>{formatMoney(payLink.amountMinor)}</b></span>
        {payLink.days ? <span><small>Made in</small><b>about {payLink.days} days</b></span> : null}
      </span>
      {href && (
        <Link to={href} className="cpl__go">
          {mine ? 'Open the request' : 'View & pay'} <Icon name="right" size={14} />
        </Link>
      )}
      <span className="cpl__note"><Icon name="truck" size={12} /> Paid direct · tracked to the door · closes when it arrives</span>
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

/** The artist's form: what the commission is, its price and time, sent into this chat. */
export function PayLinkSheet({ studio, customer, customerName, onClose, onSent }: {
  studio: ServiceStoreRole;
  customer: string;
  customerName: string;
  onClose: () => void;
  onSent: () => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState(0);
  const [days, setDays] = useState('');
  const [pieceId, setPieceId] = useState('');
  const [pieces, setPieces] = useState<PublicPiece[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Pieces it could be modelled on: made to order, or past work.
    void api.storePage('artist', studio.slug).then((view) => {
      setPieces(view.store.portfolio.filter((piece) => piece.state !== 'ready' && piece.state !== 'reserved'));
    }).catch(() => undefined);
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [studio.slug, onClose]);

  function pick(id: string) {
    setPieceId(id);
    const piece = pieces.find((row) => row.id === id);
    if (piece && !title.trim()) setTitle(`Custom piece like “${piece.title || piece.caption}”`);
    if (piece?.priceMinor && !amount) setAmount(piece.priceMinor);
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.createPaymentLink('artist', studio.ownerId, {
        title, description, amountMinor: amount, days: Number(days) || undefined, customer, pieceId: pieceId || undefined,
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
          <span><small>{studio.name}</small><h2>Payment link for {customerName}</h2></span>
          <button type="button" className="iconbtn" onClick={onClose} aria-label="Close"><Icon name="close" size={16} /></button>
        </div>
        <div className="cps__body">
          <p className="faint">It lands in this chat as a card. Only {customerName} can open it. Once paid, you make it, dispatch it with a tracking number, and they close it when it arrives.</p>
          {pieces.length > 0 && (
            <label className="field"><span>Based on a portfolio piece (optional)</span>
              <select value={pieceId} onChange={(e) => pick(e.target.value)}>
                <option value="">Nothing in particular</option>
                {pieces.map((piece) => <option key={piece.id} value={piece.id}>{piece.title || piece.caption}</option>)}
              </select></label>
          )}
          <label className="field"><span>What you will make</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="1/6 custom bust, battle-worn repaint" required /></label>
          <label className="field"><span>Details</span>
            <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000}
              placeholder="What is included, finish, how it is packed, shipping." /></label>
          <div className="field-row">
            <label className="field"><span>Price</span><MoneyInput label="Price" value={amount} onChange={setAmount} /></label>
            <label className="field"><span>Days to make</span><input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} placeholder="21" /></label>
          </div>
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
