import { Suspense, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Order, PaymentClaim, StageEvent } from '@shared/models';
import { formatDateOrdinal, formatMoney, timeAgo } from '../format';
import { Modal } from './ui';
import '../styles/PaymentProof.css';
import { onDemand } from '../onDemand';

// The full-screen viewer, only fetched once a screenshot is opened.
const Lightbox = onDemand(() => import('./Lightbox').then((module) => module.Lightbox), 'box');

/** "Buyer paid directly." or "Buyer paid directly — reference X." - what the API notes for a payment claim. */
const PAID_NOTE = /^Buyer paid directly(?: — reference (.+?))?\.$/;

type ProofOrder = Pick<Order, 'currency'> & Partial<Pick<Order, 'paymentClaim' | 'pastClaims'>>;

/**
 * The claim a "Buyer paid directly" timeline note was written for: the one
 * with that reference made closest to the note's time.
 */
function claimFor(order: ProofOrder, at: string, reference: string | null): PaymentClaim | null {
  const claims = [...(order.pastClaims ?? []), ...(order.paymentClaim ? [order.paymentClaim] : [])]
    .filter((claim) => (claim.reference ?? null) === reference);
  const when = Date.parse(at);
  return claims.reduce<PaymentClaim | null>((best, claim) => {
    if (!best) return claim;
    return Math.abs(Date.parse(claim.claimedAt) - when) < Math.abs(Date.parse(best.claimedAt) - when) ? claim : best;
  }, null);
}

/**
 * A timeline note about a direct payment, with its reference as a link that
 * opens the proof - the reference and the screenshot the buyer sent - for the
 * buyer and the seller alike. Null for any other note, which then reads as text.
 */
export function paymentNote(order: ProofOrder, event: Pick<StageEvent, 'note' | 'enteredAt'>) {
  const match = event.note ? PAID_NOTE.exec(event.note) : null;
  if (!match) return null;
  const reference = match[1] ?? null;
  const claim = claimFor(order, event.enteredAt, reference);
  // Nothing to open: no reference and no screenshot kept.
  if (!reference && !claim?.screenshot) return null;
  return <PaymentNote reference={reference} claim={claim} currency={order.currency} />;
}

function PaymentNote({ reference, claim, currency }: { reference: string | null; claim: PaymentClaim | null; currency: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      Buyer paid directly — {reference ? 'reference ' : ''}
      <button type="button" className="payproof__link" onClick={() => setOpen(true)}
        aria-label={reference ? `See the payment proof for reference ${reference}` : 'See the payment screenshot'}>
        {reference ?? 'see the screenshot'}
      </button>.
      {open && <PaymentProofModal reference={reference} claim={claim} currency={currency} onClose={() => setOpen(false)} />}
    </>
  );
}

const DECISION: Record<'accepted' | 'denied' | 'waiting', { label: string; tone: string }> = {
  accepted: { label: 'Seller confirmed it arrived', tone: 'ok' },
  denied: { label: 'Seller said it did not arrive', tone: 'danger' },
  waiting: { label: 'Waiting for the seller to check', tone: 'wait' },
};

/** The proof of one direct payment: what was paid, when, the reference and the screenshot. */
export function PaymentProofModal({ reference, claim, currency, onClose }: {
  reference: string | null;
  claim: PaymentClaim | null;
  currency: string;
  onClose: () => void;
}) {
  const decision = DECISION[claim?.decision ?? 'waiting'];
  // Where the small screenshot sat when it was tapped; null while it is not enlarged.
  const [zoomed, setZoomed] = useState<DOMRect | null>(null);
  return createPortal(
    // Escape on the enlarged screenshot closes only that, back to the proof.
    <Modal title="Payment proof" onClose={() => { if (!zoomed) onClose(); }}>
      <div className="stack">
        <dl className="payproof__facts">
          {claim?.amountMinor ? <><dt>Amount</dt><dd>{formatMoney(claim.amountMinor, currency)}</dd></> : null}
          {claim && <><dt>Sent</dt><dd>{formatDateOrdinal(claim.claimedAt)} · {timeAgo(claim.claimedAt)}</dd></>}
          <dt>Reference</dt><dd className="mono">{reference ?? claim?.reference ?? 'None given'}</dd>
          {claim && <><dt>Status</dt><dd className={`payproof__status payproof__status--${decision.tone}`}>{decision.label}</dd></>}
        </dl>
        {claim?.decision === 'denied' && claim.decidedReason && (
          <p className="payproof__said"><b>Seller:</b> “{claim.decidedReason}”</p>
        )}
        {claim?.screenshot ? (
          <button type="button" className="payproof__shot" aria-label="Enlarge the payment screenshot"
            onClick={(event) => setZoomed(event.currentTarget.getBoundingClientRect())}>
            <img src={claim.screenshot} alt={`Screenshot of the payment${reference ? ` with reference ${reference}` : ''}`} />
          </button>
        ) : (
          <p className="faint" style={{ margin: 0 }}>No screenshot was sent with this payment - only the reference.</p>
        )}
      </div>
      {zoomed && claim?.screenshot && (
        <Suspense fallback={null}>
          <Lightbox plain photos={[claim.screenshot]} start={0} origin={zoomed} onClose={() => setZoomed(null)} />
        </Suspense>
      )}
    </Modal>,
    document.body,
  );
}
