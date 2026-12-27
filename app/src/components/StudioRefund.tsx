import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { BuyerReversalDetails } from '@shared/models';
import { refundToSend, type StudioRefund } from '@shared/studio-refund';
import { formatDateOrdinal, formatMoney } from '../format';
import { Lightbox } from './Lightbox';
import { ProofPicker } from './ProofPicker';
import { Icon } from './ui';
import '../styles/StudioRefund.css';

/**
 * Money going back after an artist cancelled an order that was paid for, as
 * either side sees it. The artist: where to send it, then the proof that it
 * went. The customer: where it is, and the two buttons to say whether it came.
 * One panel for studio orders and for commissions on something bought from a
 * shop, so the two never tell a different story.
 */
export function StudioRefundPanel({ refund, side, studio, customer, to = null, needsDetails = false, canAsk = false, busy, onAsk, onSend, onAnswer }: {
  refund: StudioRefund;
  side: 'store' | 'customer';
  studio: string;
  customer: string;
  /** Where the customer wants it, for the artist while it is owed. */
  to?: BuyerReversalDetails | null;
  /** The customer has not said where to send it. */
  needsDetails?: boolean;
  canAsk?: boolean;
  busy: boolean;
  onAsk?: () => void;
  onSend?: (body: { reference: string; screenshotUrl: string }) => void;
  onAnswer?: (received: boolean) => void;
}) {
  const [reference, setReference] = useState('');
  const [shot, setShot] = useState<string | null>(null);
  const [viewing, setViewing] = useState(false);
  const amount = formatMoney(refund.amountMinor);
  const owed = refundToSend(refund);
  const failed = refund.answer === 'not_received';
  const customerSide = side === 'customer';

  function send(event: FormEvent) {
    event.preventDefault();
    if (shot) onSend?.({ reference: reference.trim(), screenshotUrl: shot });
  }

  if (refund.amountMinor === 0) {
    return refund.creditMinor > 0
      ? <p className="srf">{formatMoney(refund.creditMinor)} of store credit went back to {customerSide ? 'you' : customer}.</p> : null;
  }
  if (refund.givenUpAt) {
    return <p className="srf">{customerSide ? 'You' : customer} closed the account and gave up the {amount} refund. There is nothing to send.</p>;
  }
  return (
    <section className="srf" aria-label="Refund">
      <div className="srf__head">
        <span>{customerSide ? 'Refund to you' : `Refund to ${customer}`}</span>
        <b>{amount}</b>
      </div>
      {refund.creditMinor > 0 && <p className="faint">Another {formatMoney(refund.creditMinor)} was store credit, and is already back.</p>}
      {refund.sentAt && (
        <p>
          {customerSide ? `${studio} sent it` : 'You sent it'} on {formatDateOrdinal(refund.sentAt)}{refund.reference ? ` · ref ${refund.reference}` : ''}.
          {refund.screenshotUrl && <> <button type="button" className="linkbtn" onClick={() => setViewing(true)}>See the screenshot</button></>}
        </p>
      )}
      {viewing && refund.screenshotUrl && <Lightbox photos={[refund.screenshotUrl]} start={0} plain onClose={() => setViewing(false)} />}
      {refund.answer === 'received' && <p className="srf__ok"><Icon name="check" size={14} /> {customerSide ? 'You have it.' : `${customer} has it.`}</p>}

      {customerSide && !refund.sentAt && !needsDetails && <p>{studio} sends it to the refund details in your wallet. You are told here when it is on its way.</p>}
      {customerSide && owed && needsDetails && (
        <div className="srf__ask">
          <p>Tell {studio} where to send it.</p>
          <Link className="btn btn--sm" to="/wallet?tab=details">Add your refund details</Link>
        </div>
      )}
      {customerSide && failed && <p>You said it has not arrived. {studio} has been told. If it comes, tap “It arrived”.</p>}
      {customerSide && refund.sentAt && refund.answer !== 'received' && (
        <div className="row srf__acts">
          <button type="button" className="btn" disabled={busy} onClick={() => onAnswer?.(true)}><Icon name="check" size={14} /> It arrived</button>
          {!failed && <button type="button" className="btn btn--danger" disabled={busy} onClick={() => onAnswer?.(false)}><Icon name="close" size={14} /> Not received</button>}
        </div>
      )}

      {!customerSide && failed && <p className="srf__warn">{customer} says it has not arrived. Check the transfer, and send it again if it failed.</p>}
      {!customerSide && refund.sentAt && !refund.answer && <p className="faint">Waiting for {customer} to say it arrived.</p>}
      {!customerSide && owed && !to && (
        <div className="srf__ask">
          <p>{customer} has not said where to send it yet. You are told as soon as they do.</p>
          {canAsk && <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={onAsk}>Ask them again</button>}
        </div>
      )}
      {!customerSide && owed && to && (
        <form className="stack" onSubmit={send}>
          <dl className="srf__to">
            <div><dt>Send it to</dt><dd><b>{to.identifier}</b></dd></div>
            <div><dt>Name</dt><dd>{to.accountName}</dd></div>
            <div><dt>By</dt><dd>{to.method}</dd></div>
            {to.notes && <div><dt>Note</dt><dd>{to.notes}</dd></div>}
          </dl>
          {to.qrCodeUrl && <img src={to.qrCodeUrl} alt={`${customer}'s payment QR code`} className="srf__qr" loading="lazy" decoding="async" />}
          <label className="field"><span>Reference of your transfer (optional)</span>
            <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UPI ref / UTR" maxLength={80} /></label>
          <div className="field"><span>Screenshot of your transfer *</span><ProofPicker value={shot} onChange={setShot} /></div>
          <button type="submit" className="btn" disabled={busy || !shot}>{busy ? 'Saving…' : `I have sent back ${amount}`}</button>
        </form>
      )}
    </section>
  );
}
