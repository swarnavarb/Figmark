import { useState } from 'react';
import { Link } from 'react-router-dom';
import { settlementLine, settlementNext, settlementRest, type DisputePurchase, type MoneyBack } from '@shared/disputes';
import { PAYMENT_METHOD_LABELS } from '@shared/payments';
import type { SettlementKind } from '@shared/models';
import type { DisputeView } from '../api';
import { formatDateOrdinal, formatMoney, fromMinor, toMinor } from '../format';

/**
 * The money side of a dispute: the purchase it is about, and the form any of
 * the three uses to propose how to settle it.
 */

const BACK_STATUS: Record<MoneyBack['status'], { text: string; tone: string }> = {
  received: { text: 'Received', tone: 'ok' },
  credited: { text: 'Given', tone: 'ok' },
  awaiting: { text: 'Sent, buyer to confirm', tone: 'warn' },
  not_received: { text: 'Buyer says not received', tone: 'danger' },
  owed: { text: 'Owed, not sent yet', tone: 'warn' },
  kept: { text: 'Kept as credit by the shop', tone: 'warn' },
  choosing: { text: 'Buyer still to choose', tone: 'warn' },
};
const BACK_KIND: Record<MoneyBack['kind'], string> = { refund: 'Refund', store_credit: 'Store credit', moved: 'Moved to another order' };

/** What was bought, what was paid, and what has been given back. The same for all three. */
export function PurchaseCard({ purchase, currency, orderLink }: {
  purchase: DisputePurchase; currency: string;
  /** The order's own page, for the two sides; a community manager has none. */
  orderLink: string | null;
}) {
  const money = (minor: number) => formatMoney(minor, currency);
  const settled = purchase.back.filter((entry) => entry.onOrder && entry.kind !== 'moved' && ['received', 'credited'].includes(entry.status));
  const givenBack = settled.reduce((sum, entry) => sum + entry.amountMinor, 0);
  const claim = purchase.claim && purchase.claim.decision !== 'accepted' ? purchase.claim : null;
  const name = purchase.link
    ? <Link to={purchase.link} className="dbuy__name">{purchase.itemName} ↗</Link>
    : <b className="dbuy__name">{purchase.itemName}</b>;
  return (
    <section className="card card--pad stack dbuy" aria-label="The purchase">
      <div className="dbuy__item">
        {purchase.photoUrl && <img className="dbuy__photo" src={purchase.photoUrl} alt="" loading="lazy" decoding="async" />}
        <div className="dbuy__what">
          {name}
          <span className="faint">
            {purchase.quantity} × {money(purchase.unitPriceMinor)} · {purchase.condition} · bought {formatDateOrdinal(purchase.boughtAt)}
          </span>
          <span className="faint">{PAYMENT_METHOD_LABELS[purchase.method]}</span>
          {orderLink && <Link to={orderLink} className="dbuy__order">Open the order</Link>}
        </div>
      </div>

      <dl className="dbuy__stats">
        <div><dt>Total</dt><dd>{money(purchase.totalMinor)}</dd></div>
        <div><dt>Paid</dt><dd>{money(purchase.paidMinor)}</dd></div>
        <div><dt>Still to pay</dt><dd>{money(purchase.outstandingMinor)}</dd></div>
        <div><dt>Given back</dt><dd>{money(givenBack)}</dd></div>
      </dl>

      {purchase.lines.length > 1 && (
        <p className="faint dbuy__lines">
          {purchase.lines.map((line) => `${line.label} ${line.amountMinor < 0 ? '−' : ''}${money(Math.abs(line.amountMinor))}`).join(' · ')}
        </p>
      )}

      <div className="dbuy__block">
        <b>Payments</b>
        {purchase.payments.length === 0 && !claim && <span className="faint">Nothing paid yet.</span>}
        <ul className="dbuy__list">
          {purchase.payments.map((payment) => (
            <li key={payment.id}>
              <span className="dbuy__main">{payment.label}<small>{formatDateOrdinal(payment.at)}{payment.reference ? ` · Ref ${payment.reference}` : ''}</small></span>
              <b>{money(payment.amountMinor)}</b>
            </li>
          ))}
          {claim && (
            <li>
              <span className="dbuy__main">
                Buyer says they paid
                <small>
                  {formatDateOrdinal(claim.at)}{claim.reference ? ` · Ref ${claim.reference}` : ''}
                  {claim.proofUrl && <> · <a href={claim.proofUrl} target="_blank" rel="noreferrer noopener">Screenshot</a></>}
                </small>
                <small className={claim.decision === 'denied' ? 'dbuy__tone--danger' : 'dbuy__tone--warn'}>
                  {claim.decision === 'denied' ? `Shop says it did not arrive${claim.reason ? `: ${claim.reason}` : ''}` : 'Shop has not answered yet'}
                </small>
              </span>
              {claim.amountMinor !== null && <b>{money(claim.amountMinor)}</b>}
            </li>
          )}
        </ul>
      </div>

      <div className="dbuy__block">
        <b>Refunds and credit</b>
        {purchase.back.length === 0 && <span className="faint">None before or during this dispute.</span>}
        <ul className="dbuy__list">
          {purchase.back.map((entry) => (
            <li key={entry.id}>
              <span className="dbuy__main">
                {BACK_KIND[entry.kind]}
                <small>
                  {formatDateOrdinal(entry.at)} · {entry.during ? 'during the dispute' : 'before the dispute'}
                  {entry.reference ? ` · Ref ${entry.reference}` : ''}
                  {entry.proofUrl && <> · <a href={entry.proofUrl} target="_blank" rel="noreferrer noopener">Screenshot</a></>}
                </small>
                <small>{entry.why}{entry.onOrder ? '' : ' · given by the shop, not for this order in particular'}</small>
                <small className={`dbuy__tone--${BACK_STATUS[entry.status].tone}`}>{BACK_STATUS[entry.status].text}</small>
              </span>
              <b>{money(entry.amountMinor)}</b>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

const KIND_LABEL: Record<SettlementKind, string> = {
  refund: '💸 Refund', store_credit: '🎁 Store credit', replacement: '📦 Replacement', other: '✍️ Something else',
};

/** What each choice does, in this dispute's terms. */
function kindHint(kind: SettlementKind, held: boolean): string {
  switch (kind) {
    case 'refund': return held ? 'Out of the payment Figmark holds. The rest goes to the shop.' : 'The shop sends it to the buyer\'s UPI or bank. The buyer confirms it was received.';
    case 'store_credit': return held ? 'Added to the buyer\'s wallet automatically. The held payment goes to the shop.' : 'Added to the buyer\'s wallet automatically. The shop sends nothing.';
    case 'replacement': return held ? 'The shop sends another or the missing part. The held payment goes to the shop.' : 'The shop sends another, or the missing part.';
    case 'other': return held ? 'The held payment goes to the shop.' : 'Say what you both do. No money moves here.';
  }
}

/** Propose how to settle it. Any of the three can; whoever did not propose it has to accept. */
export function SettleForm({ view, busy, onSend, onCancel }: {
  view: DisputeView;
  busy: string | null;
  onSend: (body: { kind: SettlementKind; amountMinor?: number; returnItem?: boolean; terms: string }) => void;
  onCancel: () => void;
}) {
  const settle = view.purchase?.settle ?? { kinds: ['other'] as SettlementKind[], maxMinor: 0, held: false };
  const [kind, setKind] = useState<SettlementKind>(settle.kinds[0] ?? 'other');
  const [amount, setAmount] = useState('');
  const [returnItem, setReturnItem] = useState(false);
  const [terms, setTerms] = useState('');

  const money = (minor: number) => formatMoney(minor, view.currency);
  const shop = view.parties.seller?.name ?? 'the shop';
  const priced = kind === 'refund' || kind === 'store_credit';
  const typed = priced ? toMinor(amount) : 0;
  const amountMinor = Number.isFinite(typed) ? typed : 0;
  const over = priced && amountMinor > settle.maxMinor;
  const ready = priced ? amountMinor > 0 && !over : (kind === 'other' && settle.held) || terms.trim().length >= 4;
  const line = priced && !(amountMinor > 0) ? '' : settlementLine({ kind, amountMinor, refundMinor: 0, returnItem: priced && returnItem }, settle.held, shop);
  const others = view.role === 'manager' ? 'Both sides have' : 'The other side has';

  return (
    <form className="form card card--pad" onSubmit={(event) => {
      event.preventDefault();
      if (ready) onSend({ kind, terms: terms.trim(), ...(priced ? { amountMinor, returnItem } : {}) });
    }}>
      <span className="card__title">Propose a settlement</span>
      {settle.kinds.length > 1 && (
        <div className="decide__sides" role="radiogroup" aria-label="How to settle it">
          {settle.kinds.map((option) => (
            <label key={option} className={`raise__manager${kind === option ? ' is-on' : ''}`}>
              <input type="radio" name="settle-kind" checked={kind === option} onChange={() => setKind(option)} />
              <b>{option === 'other' && settle.held ? '✍️ No money back' : KIND_LABEL[option]}</b>
              <span className="faint">{kindHint(option, settle.held)}</span>
            </label>
          ))}
        </div>
      )}
      {priced && (
        <>
          <label className="field">
            <span>{kind === 'refund' ? 'Refund amount' : 'Store credit amount'}</span>
            <input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" placeholder={fromMinor(settle.maxMinor)} />
            <span className="field__hint" style={over ? { color: 'var(--danger-text)' } : undefined}>Up to {money(settle.maxMinor)}</span>
          </label>
          <div className="row">
            {[['Full', 1], ['Half', 2], ['Quarter', 4]].map(([label, part]) => (
              <button key={label} type="button" className="btn btn--ghost btn--sm"
                onClick={() => setAmount(fromMinor(Math.round(settle.maxMinor / Number(part) / 100) * 100 || settle.maxMinor))}>{label}</button>
            ))}
          </div>
          <label className="decide__check">
            <input type="checkbox" checked={returnItem} onChange={(event) => setReturnItem(event.target.checked)} />
            The buyer sends the item back
          </label>
        </>
      )}
      <label className="field">
        <span>{priced || (kind === 'other' && settle.held) ? 'Note (optional)' : kind === 'replacement' ? 'What is sent, and by when' : 'Terms'}</span>
        <textarea rows={2} maxLength={500} value={terms} onChange={(event) => setTerms(event.target.value)}
          placeholder={kind === 'replacement' ? 'A new left arm, sent by Friday.' : priced ? 'For the chipped paint.' : 'What each side agrees to do.'} />
      </label>
      {priced && <p className="notice notice--info" style={{ margin: 0 }}>{[settlementNext({ kind }, settle.held, shop), over ? '' : settlementRest({ kind, amountMinor }, settle)].filter(Boolean).join(' ')}</p>}
      <p className="faint" style={{ margin: 0 }}>{line && `${line}. `}{others} to accept. Then it is settled: nobody wins or loses.</p>
      <div className="row">
        <button type="submit" className="btn" disabled={busy !== null || !ready}>{busy === 'offer' ? 'Sending…' : 'Propose'}</button>
        <button type="button" className="btn btn--quiet" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
