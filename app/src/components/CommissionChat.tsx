import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { BatteryRule, FreightLane, MessagePayLink, MessageQuote } from '@shared/models';
import { FREIGHT_MODE_LABELS, laneLabel, type FreightMode } from '@shared/service-stores';
import { BATTERY_RULE_LABELS, QUOTE_MAX_DAYS, QUOTE_STATUS_LABELS, type PublicPiece } from '@shared/service-work';
import { ApiRequestError, api, type QuoteView, type ServiceStoreRole } from '../api';
import { formatMoney } from '../format';
import { ErrorNotice, Icon } from './ui';
import { Spinner } from './Spinner';
import { MoneyInput, Picture } from './StoreKit';
import { FeeHint, JobFee, liveFeeTerms, usePricing } from './Billing';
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

/* ── A forwarder's custom quote, in the chat ─────────────────────────── */

const day = (at: number) => new Date(at).toISOString().slice(0, 10);
const shortDay = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/**
 * A forwarder prices a job per kg for the person they are chatting with -
 * on one of its routes or another - with a minimum, volumetric weight if it
 * bills by size, and the date the price stands until. The customer accepts or
 * rejects it in the chat, then ships on it like any parcel.
 */
export function QuoteSheet({ store, customer, customerName, onClose, onSent }: {
  store: ServiceStoreRole;
  customer: string;
  customerName: string;
  onClose: () => void;
  onSent: () => void;
}) {
  const [lanes, setLanes] = useState<FreightLane[]>([]);
  const [laneId, setLaneId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('India');
  const [mode, setMode] = useState<FreightMode>('air');
  const [what, setWhat] = useState('');
  const [rate, setRate] = useState(0);
  const [minKg, setMinKg] = useState('1');
  const [volumetric, setVolumetric] = useState(true);
  const [divisor, setDivisor] = useState('5000');
  const [daysMin, setDaysMin] = useState('');
  const [daysMax, setDaysMax] = useState('');
  const [batteries, setBatteries] = useState<BatteryRule>('none');
  const [expires, setExpires] = useState(day(Date.now() + 30 * 86_400_000));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lane = lanes.find((row) => row.id === laneId) ?? null;

  useEffect(() => {
    void api.storePage('forwarder', store.slug).then((view) => setLanes(view.store.lanes)).catch(() => undefined);
  }, [store.slug]);
  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);

  function pickLane(id: string) {
    setLaneId(id);
    const row = lanes.find((entry) => entry.id === id);
    if (!row) return;
    // The route's own terms as a starting point - the quote is the forwarder's to change.
    if (!rate) setRate(row.ratePerKgMinor);
    if (row.minChargeKg) setMinKg(String(row.minChargeKg));
    if (row.volumetric) { setVolumetric(true); setDivisor(String(row.volumetric.divisor)); }
    if (row.transitDaysMax) { setDaysMin(String(row.transitDaysMin ?? '')); setDaysMax(String(row.transitDaysMax)); }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.sendQuote(store.ownerId, {
        customer, what, ratePerKgMinor: rate, minChargeKg: Number(minKg) || 0,
        volumetricDivisor: volumetric ? Number(divisor) || null : null,
        transitDaysMin: Number(daysMin) || 0, transitDaysMax: Number(daysMax) || 0, batteries, note,
        expiresAt: new Date(`${expires}T23:59:00`).toISOString(),
        ...(lane ? { laneId: lane.id } : { originCountry: from, destinationCountry: to, mode }),
      });
      onSent();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not send.');
      setBusy(false);
    }
  }

  const exampleKg = Math.max(Number(minKg) || 0, 10);
  return (
    <div className="cps" role="dialog" aria-modal="true" aria-label="Send a custom quote">
      <button type="button" className="cps__scrim" aria-label="Close" onClick={onClose} />
      <form className="cps__panel" onSubmit={(event) => void send(event)}>
        <div className="cps__head">
          <span><small>{store.name}</small><h2>Custom quote for {customerName}</h2></span>
          <button type="button" className="iconbtn" onClick={onClose} aria-label="Close"><Icon name="close" size={16} /></button>
        </div>
        <div className="cps__body">
          <p className="faint">A rate per kg, sent here as a card. {customerName} accepts or rejects it; once accepted they send parcels on it, each weighed and billed at this rate like any other parcel.</p>
          <label className="field"><span>Route</span>
            <select value={laneId} onChange={(e) => pickLane(e.target.value)}>
              <option value="">Another route</option>
              {lanes.map((row) => <option key={row.id} value={row.id}>{laneLabel(row)} · {FREIGHT_MODE_LABELS[row.mode as FreightMode]?.label ?? row.mode}</option>)}
            </select></label>
          {!lane && (
            <div className="field-row cqs__route">
              <label className="field"><span>From</span><input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="China" required /></label>
              <label className="field"><span>To</span><input value={to} onChange={(e) => setTo(e.target.value)} required /></label>
              <label className="field"><span>By</span>
                <select value={mode} onChange={(e) => setMode(e.target.value as FreightMode)}>
                  {(Object.keys(FREIGHT_MODE_LABELS) as FreightMode[]).map((key) => <option key={key} value={key}>{FREIGHT_MODE_LABELS[key].label}</option>)}
                </select></label>
            </div>
          )}
          <label className="field"><span>What it is for</span>
            <input value={what} onChange={(e) => setWhat(e.target.value)} maxLength={300} placeholder="3 statue boxes, about 18 kg, every month" required /></label>
          <div className="field-row">
            <label className="field"><span>Rate per kg</span><MoneyInput label="Rate per kg" value={rate} onChange={setRate} /></label>
            <label className="field"><span>Minimum kg billed</span><input inputMode="decimal" value={minKg} onChange={(e) => setMinKg(e.target.value)} required /></label>
          </div>
          <label className="tick">
            <input type="checkbox" checked={volumetric} onChange={(e) => setVolumetric(e.target.checked)} />
            <span>Bill on volumetric weight when it is more than the actual weight</span>
          </label>
          {volumetric && (
            <label className="field"><span>Volumetric divisor <small className="faint">· L × W × H (cm) ÷ this</small></span>
              <input inputMode="numeric" value={divisor} onChange={(e) => setDivisor(e.target.value)} placeholder="5000" /></label>
          )}
          <div className="field-row">
            <label className="field"><span>Days, from</span><input inputMode="numeric" value={daysMin} onChange={(e) => setDaysMin(e.target.value)} placeholder="7" /></label>
            <label className="field"><span>to</span><input inputMode="numeric" value={daysMax} onChange={(e) => setDaysMax(e.target.value)} placeholder="10" /></label>
          </div>
          <div className="field-row">
            <label className="field"><span>Batteries</span>
              <select value={batteries} onChange={(e) => setBatteries(e.target.value as BatteryRule)}>
                {(Object.keys(BATTERY_RULE_LABELS) as BatteryRule[]).map((value) => <option key={value} value={value}>{BATTERY_RULE_LABELS[value]}</option>)}
              </select></label>
            <label className="field"><span>Valid until</span>
              <input type="date" value={expires} min={day(Date.now() + 86_400_000)} max={day(Date.now() + QUOTE_MAX_DAYS * 86_400_000)} onChange={(e) => setExpires(e.target.value)} required /></label>
          </div>
          <label className="field"><span>Note</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Duty included. Weekly sailing." /></label>
          <FeeHint kind="forwarder" perKg />
          {rate > 0 && <JobFee kind="forwarder" amountMinor={Math.round(rate * exampleKg)} kg={exampleKg} example />}
          {error && <ErrorNotice message={error} />}
        </div>
        <div className="cps__foot">
          <button type="submit" className="btn" disabled={busy || !what.trim() || !rate || !(Number(minKg) > 0)}>
            {busy ? <><Spinner size={14} /> Sending…</> : <>Send quote{rate ? ` · ${formatMoney(rate)}/kg` : ''}</>}
          </button>
        </div>
      </form>
    </div>
  );
}

/**
 * The quote's card in the chat. Its status is read live: the customer accepts
 * or rejects it right here, and once accepted gets "Send package now". The
 * forwarder's side sees where it stands and Figmark's per-kg fee.
 */
export function QuoteCard({ quote, mine }: { quote: MessageQuote; mine: boolean }) {
  const [view, setView] = useState<QuoteView | null>(null);
  const [gone, setGone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const href = `/services/quotes/forwarder/${quote.ownerId}/${quote.quoteId}`;

  useEffect(() => {
    let live = true;
    void api.serviceQuote('forwarder', quote.ownerId, quote.quoteId).then((next) => live && setView(next)).catch(() => live && setGone(true));
    return () => { live = false; };
  }, [quote.ownerId, quote.quoteId]);

  async function answer(action: 'accept' | 'reject') {
    setBusy(true);
    setError(null);
    try {
      setView(await api.actOnQuote('forwarder', quote.ownerId, quote.quoteId, { action, seenAt: view?.quote.offer?.sentAt }));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not go through.');
    } finally {
      setBusy(false);
    }
  }

  // A later price on the same quote replaces this card's terms: the live offer wins.
  const offer = view?.quote.offer;
  const rate = offer?.ratePerKgMinor ?? quote.ratePerKgMinor;
  const minKg = offer?.minChargeKg ?? quote.minChargeKg;
  const divisor = offer ? offer.volumetric?.divisor ?? null : quote.volumetricDivisor;
  const status = view?.quote.status;
  const stale = Boolean(offer && offer.ratePerKgMinor !== quote.ratePerKgMinor);
  return (
    <div className={`cpl cqc${mine ? ' cpl--mine' : ''}`}>
      <span className="cpl__top">
        <span className="cpl__mark" aria-hidden="true"><Icon name="plane" size={18} /></span>
        <span className="cpl__what">
          <small>Custom quote · {quote.storeName} · {quote.number}</small>
          <b>{quote.route}</b>
          {(offer?.note ?? quote.note) && <span>{offer?.note ?? quote.note}</span>}
        </span>
      </span>
      <span className="cpl__facts cqc__facts">
        <span><small>Rate</small><b>{formatMoney(rate)}/kg</b></span>
        <span><small>Minimum</small><b>{minKg} kg</b></span>
        <span><small>Billed on</small><b>{divisor ? `Actual or volumetric ÷${divisor}` : 'Actual weight'}</b></span>
        <span><small>Transit</small><b>{quote.transitDaysMax ? `${quote.transitDaysMin}–${quote.transitDaysMax} days` : '—'}</b></span>
      </span>
      {gone ? (
        <span className="cqc__state">This quote has expired or was deleted.</span>
      ) : !view ? (
        <span className="cqc__state"><Spinner size={12} /> Checking…</span>
      ) : view.side === 'customer' ? (
        status === 'quoted' ? (
          <span className="cqc__acts">
            <button type="button" className="btn" disabled={busy} onClick={() => void answer('accept')}><Icon name="check" size={14} /> Accept quote</button>
            <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => void answer('reject')}>Reject</button>
          </span>
        ) : status === 'accepted' ? (
          <span className="cqc__acts">
            <Link to={`${href}?ship=1`} className="btn cqc__ship"><Icon name="truck" size={14} /> Send package now</Link>
            <span className="cqc__ok"><Icon name="check" size={12} /> Accepted · valid until {shortDay(view.quote.expiresAt)}</span>
          </span>
        ) : (
          <span className="cqc__state">{status === 'rejected' ? 'You rejected this quote.' : QUOTE_STATUS_LABELS[status!]}</span>
        )
      ) : (
        <span className="cqc__store">
          <span className={`badge badge--${status === 'accepted' ? 'ok' : status === 'rejected' || status === 'declined' ? 'danger' : 'warn'}`}>{QUOTE_STATUS_LABELS[status!]}</span>
          {view.quote.used > 0 && <span className="faint">{view.quote.used} {view.quote.used === 1 ? 'parcel' : 'parcels'} on it</span>}
          <FeeHint kind="forwarder" perKg />
        </span>
      )}
      {stale && <span className="cqc__state">The price was changed since — the card shows the latest.</span>}
      {error && <ErrorNotice message={error} />}
      <Link to={href} className="cpl__note cqc__open">Open the quote <Icon name="right" size={12} /></Link>
    </div>
  );
}
