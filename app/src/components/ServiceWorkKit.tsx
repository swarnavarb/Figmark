import { AGREED, holdsTheirPiece, paidSoFar } from '@shared/service-work';
import { refundPending, refundToSend } from '@shared/studio-refund';
import { StudioRefundPanel } from './StudioRefund';
import { NOT_RECEIVED_EXTRA_DAYS, NOT_RECEIVED_MAX } from '@shared/orders';
import { reviewTextProblem } from '@shared/review-text';
import { ReviewWords, reviewWordsOk } from './ReviewWords';
import { REVIEW_PHOTO_MAX } from '@shared/models';
import { ReviewPhotoPicker, ReviewPhotoStrip, keepReviewPhotos } from './ReviewPhotos';
import { useToast } from './Feedback';
import { askForReviewsNow } from './PendingReviewsPrompt';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { BatteryContent, FreightLane, InfoRow, PriceOption, ServiceFormField, StoreWarehouse } from '@shared/models';
import { COUNTRY_CHOICES, countryFlag } from '@shared/countries';
import type { StoreKind } from '@shared/service-stores';
import {
  coverToReturnMinor,
  BASIS_LABELS, CHANNEL_MAX_CHARS, actionLabelsFor, shipsHome, addressComplete, addressLine, answerText, billFor, deliveryOf, emptyAddress, flowOf,
  needsDelivery, statusLabel, QUOTE_STATUS_LABELS, billQuote, type BillQuote, PARCEL_REMIND_AFTER_DAYS, parcelClosesAt,
  type AddressValue, type AnswerValue, type Answers, type ChannelMessage, type Dimensions, type Estimate, type ItemRow,
  type CustomQuote, type RequestAction, type RequestBill, type RequestPayment, type ServiceRequest, type Standing,
  smallestPartMinor,
} from '@shared/service-work';
import { FREIGHT_MODE_LABELS, laneLabel, type FreightMode } from '@shared/service-stores';
import { platformFee } from '@shared/billing';
import { ApiRequestError, api, type ChannelView, type RequestView, type StoreReviewRow, type TeamRow } from '../api';
import { useSession } from '../session';
import { formatMoney, timeAgo, formatShortDate } from '../format';
import { EmptyState, ErrorNotice, Icon, Modal } from './ui';
import { JobFee } from './Billing';
import { Spinner } from './Spinner';
import { DecimalInput } from './DecimalInput';
import { MoneyInput, Picture } from './StoreKit';
import { markSeen } from './channelSeen';
import { Lightbox } from './Lightbox';
import { defaultAddress, type AddressInput as SavedAddressInput, type ShippingAddress } from '@shared/shipping';
import { shrink } from './PhotoManager';
import { ReviewWhen } from './ReviewKind';
import '../styles/ServiceWorkKit.css';
import { useDraftUploads } from '../draft-uploads';
import { AddressForm, emptyAddressInput, usePinPlace } from './Shipping';
import { RaiseDisputeModal } from './DisputeFlows';
import { PARCEL_CUSTOMER_REASONS, PARCEL_REASON_LABELS, PARCEL_STORE_REASONS, parcelDisputeReason } from '@shared/disputes';
import { ProofPicker } from './ProofPicker';
import { RestockChoice } from './RestockChoice';

/**
 * The pieces every screen of a store's direct work is drawn from: the page a
 * customer reads, the form they send, the request they follow, and the
 * dashboard the team works from. One set, so a status reads the same on
 * either side of a request.
 */

/* ── Standing ────────────────────────────────────────────────────────── */

export function Stars({ value, size = 14, onPick }: { value: number; size?: number; onPick?: (stars: number) => void }) {
  return (
    <span className={`svk-stars${onPick ? ' svk-stars--pick' : ''}`} role={onPick ? 'radiogroup' : 'img'}
      aria-label={onPick ? 'Rating' : `${value} out of 5`}>
      {[1, 2, 3, 4, 5].map((star) => {
        const on = star <= Math.round(value);
        return onPick ? (
          <button key={star} type="button" role="radio" aria-checked={star === value} aria-label={`${star} star${star === 1 ? '' : 's'}`}
            className={on ? 'is-on' : ''} onClick={() => onPick(star)} style={{ fontSize: size }}>★</button>
        ) : <span key={star} className={on ? 'is-on' : ''} style={{ fontSize: size }} aria-hidden="true">★</span>;
      })}
    </span>
  );
}

/** Level, rating and reliability, as chips under a store's name. */
export function StandingChips({ standing, followers, record }: { standing: Standing; followers?: number; record?: { trust: number | null; disputesWon: number; disputesLost: number } }) {
  return (
    <>
      <span className="svk-chip svk-chip--level" title={standing.next ? `${standing.points} of ${standing.next} points to the next level` : 'Top level'}>
        Lv {standing.level} · {standing.title}
      </span>
      {standing.rating !== null ? (
        <span className="svk-chip"><span className="svk-chip__star">★</span> {standing.rating.toFixed(1)} <span className="faint">({standing.reviews})</span></span>
      ) : <span className="svk-chip faint">No ratings yet</span>}
      {record && record.trust !== null && <span className="svk-chip" title="Trust score, from ratings by paying customers and the dispute record">🛡️ Trust {record.trust}</span>}
      {standing.reliability !== null && <span className="svk-chip svk-chip--ok">{standing.reliability}% delivered</span>}
      {record && (record.disputesWon > 0 || record.disputesLost > 0) && (
        <span className="svk-chip" title="Disputes decided, won and lost">⚖️ {record.disputesWon} won · {record.disputesLost} lost</span>
      )}
      {followers !== undefined && <span className="svk-chip">{followers} {followers === 1 ? 'follower' : 'followers'}</span>}
    </>
  );
}

/* ── Prices ──────────────────────────────────────────────────────────── */

/** The product-specific prices on a route or service, pickable when `onPick` is given. */
export function PriceOptions({ options, picked, onPick, baseLabel, baseMinor, baseBasis = 'kg' }: {
  options: readonly PriceOption[]; picked?: string | null; onPick?: (id: string | null) => void;
  baseLabel: string; baseMinor: number; baseBasis?: PriceOption['basis'];
}) {
  const rows: { id: string | null; name: string; basis: PriceOption['basis']; priceMinor: number; note: string }[] = [
    ...(baseMinor > 0 ? [{ id: null, name: baseLabel, basis: baseBasis, priceMinor: baseMinor, note: '' }] : []),
    ...options,
  ];
  if (rows.length === 0) return null;
  return (
    <div className="svk-prices" role={onPick ? 'radiogroup' : undefined}>
      {rows.map((row) => {
        const on = onPick ? (picked ?? null) === row.id : false;
        const inner = (
          <>
            <span className="svk-price__name">{row.name}{row.note && <small>{row.note}</small>}</span>
            <span className="svk-price__amount">{formatMoney(row.priceMinor)}<small> {BASIS_LABELS[row.basis]}</small></span>
          </>
        );
        return onPick ? (
          <button key={row.id ?? 'base'} type="button" role="radio" aria-checked={on}
            className={`svk-price svk-price--tap${on ? ' is-on' : ''}`} onClick={() => onPick(row.id)}>{inner}</button>
        ) : <div key={row.id ?? 'base'} className="svk-price">{inner}</div>;
      })}
    </div>
  );
}

/**
 * Where a customer sends their goods - every address, set apart from the rest
 * of the page, each with a button to copy it whole.
 */
export function WarehouseCards({ warehouses, reference }: { warehouses: readonly StoreWarehouse[]; reference?: string | null }) {
  const [copied, setCopied] = useState<number | null>(null);
  if (warehouses.length === 0) return null;
  async function copy(index: number, row: StoreWarehouse) {
    const text = [reference ? `${reference}` : '', row.address, row.contact].filter(Boolean).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(index);
      window.setTimeout(() => setCopied((current) => (current === index ? null : current)), 1800);
    } catch { /* nothing to copy to */ }
  }
  return (
    <div className="svk-wh">
      {warehouses.map((row, index) => (
        <div key={`${row.address}-${index}`} className="svk-wh__card">
          <span className="svk-wh__head">
            <Icon name="home" size={14} />
            <b>{row.name || (warehouses.length > 1 ? `Warehouse ${index + 1}` : 'Warehouse')}</b>
            <button type="button" className="btn btn--ghost btn--sm svk-wh__copy" onClick={() => void copy(index, row)}>
              {copied === index ? <><Icon name="check" size={12} /> Copied</> : 'Copy'}
            </button>
          </span>
          {reference && <span className="svk-wh__ref">Mark it <b>{reference}</b></span>}
          <p>{row.address}</p>
          {(row.contact || row.hours) && <span className="faint">{[row.contact, row.hours].filter(Boolean).join(' · ')}</span>}
        </div>
      ))}
    </div>
  );
}

/** Short rows of name and price - cover plans, extras - with "Free" where it is. */
export function PriceRows({ rows }: { rows: readonly { id: string; name: string; price: string; note?: string }[] }) {
  if (rows.length === 0) return null;
  return (
    <ul className="svk-rows">
      {rows.map((row) => (
        <li key={row.id}><span>{row.name}{row.note && <small>{row.note}</small>}</span><b>{row.price}</b></li>
      ))}
    </ul>
  );
}

export function InfoRows({ rows }: { rows: readonly InfoRow[] | undefined }) {
  if (!rows || rows.length === 0) return null;
  return (
    <dl className="svk-info">
      {rows.map((row) => (
        <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>
      ))}
    </dl>
  );
}

export function EstimateBox({ estimate, note, totalLabel = 'Estimate' }: { estimate: Estimate; note?: ReactNode; totalLabel?: string }) {
  return (
    <div className="svk-estimate" aria-live="polite">
      {estimate.lines.map((line) => (
        <span key={line.label} className="svk-estimate__line"><span>{line.label}</span><b>{line.minor === 0 ? 'Free' : formatMoney(line.minor)}</b></span>
      ))}
      <span className="svk-estimate__total"><span>{totalLabel}</span><b>{formatMoney(estimate.totalMinor)}</b></span>
      {note && <span className="faint svk-estimate__note">{note}</span>}
    </div>
  );
}

/* ── The form ────────────────────────────────────────────────────────── */

function ItemsInput({ value, onChange }: { value: ItemRow[]; onChange: (rows: ItemRow[]) => void }) {
  const rows = value.length > 0 ? value : [{ name: '', qty: 1, valueMinor: 0 }];
  const set = (index: number, patch: Partial<ItemRow>) => onChange(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  return (
    <div className="svk-itemlist">
      {rows.map((row, index) => (
        <div key={index} className="svk-itemlist__row">
          <input value={row.name} placeholder="Item" aria-label={`Item ${index + 1}`} onChange={(e) => set(index, { name: e.target.value })} />
          <input inputMode="numeric" value={row.qty || ''} aria-label="How many" placeholder="Qty" className="svk-itemlist__qty"
            onChange={(e) => set(index, { qty: Number(e.target.value) || 0 })} />
          <MoneyInput label="Value each" value={row.valueMinor} onChange={(valueMinor) => set(index, { valueMinor })} placeholder="Value" />
          {rows.length > 1 && (
            <button type="button" className="btn btn--quiet btn--sm" aria-label="Remove item" onClick={() => onChange(rows.filter((_, at) => at !== index))}>
              <Icon name="close" size={13} />
            </button>
          )}
        </div>
      ))}
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => onChange([...rows, { name: '', qty: 1, valueMinor: 0 }])}>
        <Icon name="plus" size={13} /> Add an item
      </button>
    </div>
  );
}

export function AddressInput({ value, onChange }: { value: AddressValue | null; onChange: (next: AddressValue) => void }) {
  const a = value ?? emptyAddress();
  const set = (patch: Partial<AddressValue>) => onChange({ ...a, ...patch });
  // The PIN comes first and fills in the city and state; one typed over is left be.
  const { place, finding } = usePinPlace(a.pincode);
  const filled = useRef({ city: '', state: '' });
  const latest = useRef(a);
  latest.current = a;
  useEffect(() => {
    if (!place) return;
    const now = latest.current;
    const patch: Partial<AddressValue> = {};
    if (place.state && (!now.state || now.state === filled.current.state)) { patch.state = place.state; filled.current.state = place.state; }
    if (place.city && (!now.city || now.city === filled.current.city)) { patch.city = place.city; filled.current.city = place.city; }
    if (Object.keys(patch).length) onChange({ ...now, ...patch });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place]);
  return (
    <div className="svk-address">
      <input value={a.name} placeholder="Full name" aria-label="Full name" autoComplete="name" onChange={(e) => set({ name: e.target.value })} />
      <input value={a.phone} placeholder="Phone" aria-label="Phone" inputMode="tel" autoComplete="tel" onChange={(e) => set({ phone: e.target.value })} />
      <input value={a.pincode} placeholder="PIN code first" aria-label="PIN code" inputMode="numeric" autoComplete="postal-code" maxLength={6}
        onChange={(e) => set({ pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })} />
      <span className="svk-address__pin faint">{finding ? 'Finding the place…' : place?.city ? 'City and state filled in' : 'City and state fill in from it'}</span>
      <input value={a.city} placeholder="City" aria-label="City" autoComplete="address-level2" onChange={(e) => set({ city: e.target.value })} />
      <input value={a.state} placeholder="State" aria-label="State" autoComplete="address-level1" onChange={(e) => set({ state: e.target.value })} />
      <input className="svk-address__wide" value={a.line} placeholder="House, street, area" aria-label="Address" autoComplete="street-address"
        onChange={(e) => set({ line: e.target.value })} />
    </div>
  );
}

function DimensionsInput({ value, onChange }: { value: Dimensions | null; onChange: (next: Dimensions) => void }) {
  const d = value ?? { l: 0, w: 0, h: 0 };
  return (
    <span className="svk-dims">
      {(['l', 'w', 'h'] as const).map((side, index) => (
        <span key={side} className="svk-dims__cell">
          <DecimalInput value={d[side]} placeholder={['L', 'W', 'H'][index]} aria-label={['Length', 'Width', 'Height'][index]}
            onChange={(next) => onChange({ ...d, [side]: next })} />
          {index < 2 && <span aria-hidden="true">×</span>}
        </span>
      ))}
      <span className="faint">cm</span>
    </span>
  );
}

/** One field, drawn for its type. */
export function FieldInput({ field, value, onChange }: { field: ServiceFormField; value: AnswerValue; onChange: (next: AnswerValue) => void }) {
  const label = <span>{field.label}{field.required ? <b className="svk-req" aria-label="required"> *</b> : <span className="faint"> (optional)</span>}</span>;
  const hint = field.help ? <span className="field__hint">{field.help}</span> : null;
  switch (field.type) {
    case 'items':
      return <div className="field">{label}{hint}<ItemsInput value={(value as ItemRow[] | null) ?? []} onChange={onChange} /></div>;
    case 'address':
      return <div className="field">{label}{hint}<AddressInput value={value as AddressValue | null} onChange={onChange} /></div>;
    case 'dimensions':
      return <div className="field">{label}{hint}<DimensionsInput value={value as Dimensions | null} onChange={onChange} /></div>;
    case 'yesno':
      return (
        <div className="field">{label}{hint}
          <div className="seg" role="radiogroup" aria-label={field.label}>
            {[true, false].map((answer) => (
              <button key={String(answer)} type="button" role="radio" aria-checked={value === answer}
                className={value === answer ? 'is-on' : ''} onClick={() => onChange(answer)}>{answer ? 'Yes' : 'No'}</button>
            ))}
          </div>
        </div>
      );
    case 'choice':
      return (
        <label className="field">{label}{hint}
          <select value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)}>
            <option value="">Choose…</option>
            {(field.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </label>
      );
    case 'longtext':
      return <label className="field">{label}{hint}<textarea rows={3} value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)} /></label>;
    case 'number':
      return <label className="field">{label}{hint}<DecimalInput value={value as number | null} onChange={(next) => onChange(next || null)} /></label>;
    case 'date':
      return <label className="field">{label}{hint}<input type="date" value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)} /></label>;
    default:
      return <label className="field">{label}{hint}<input value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)} /></label>;
  }
}

export function FormFields({ fields, answers, onChange }: { fields: ServiceFormField[]; answers: Answers; onChange: (id: string, value: AnswerValue) => void }) {
  return (
    <div className="svk-form">
      {fields.map((field) => (
        <div key={field.id} className={['items', 'address', 'longtext'].includes(field.type) ? 'svk-form__wide' : ''}>
          <FieldInput field={field} value={answers[field.id] ?? null} onChange={(value) => onChange(field.id, value)} />
        </div>
      ))}
    </div>
  );
}

/** What a customer said, read back. */
export function AnswerList({ fields, answers }: { fields: ServiceFormField[]; answers: Answers }) {
  if (fields.length === 0) return null;
  return (
    <dl className="svk-info svk-info--answers">
      {fields.map((field) => (
        <div key={field.id}><dt>{field.label}</dt><dd>{answerText(field, answers[field.id] ?? null)}</dd></div>
      ))}
    </dl>
  );
}

/* ── A request ───────────────────────────────────────────────────────── */

type StatusOf = Pick<ServiceRequest, 'kind' | 'status' | 'billing'>;

export function RequestBadge({ request }: { request: StatusOf }) {
  const label = statusLabel(request);
  return <span className={`badge badge--${label.tone === 'quiet' ? 'quiet' : label.tone}`}>{label.label}</span>;
}

export function RequestProgress({ request }: { request: StatusOf }) {
  const flow = flowOf(request);
  const at = flow.indexOf(request.status);
  return (
    <span className={`svk-flow${at < 0 ? ' is-off' : ''}`} aria-hidden="true">
      {flow.map((step, index) => <span key={step} className={index <= at ? 'is-on' : ''} />)}
    </span>
  );
}

/** The tracking number a parcel is matched by: from "I've sent it", or the form. */
export function awbOf(request: Pick<ServiceRequest, 'inbound' | 'fields' | 'answers'>): string {
  if (request.inbound?.awb) return request.inbound.awb;
  const field = request.fields.find((row) => row.key === 'awb');
  const value = field ? request.answers[field.id] : null;
  return typeof value === 'string' ? value : '';
}

/** What the money line says: the bill once weighed, the quote once given, the estimate before either. */
export function priceWord(request: Pick<ServiceRequest, 'billing' | 'bill' | 'quoteMinor'> & Partial<Pick<ServiceRequest, 'work'>>): string {
  if (request.work) return 'Price';
  if (request.billing === 'arrival') return request.bill ? 'Bill' : 'Estimate';
  return request.quoteMinor !== null ? 'Quote' : 'Estimate';
}

/**
 * A store's reviews: anyone may rate the page, and ratings from finished jobs
 * carry a verified mark and how much was ordered - nothing else about the job.
 */
export function StoreReviews({ kind, ownerId, storeName, reviews, yours, canRate, signedIn, limit, onSaved }: {
  kind: StoreKind;
  ownerId: string;
  storeName: string;
  reviews: StoreReviewRow[];
  yours: { stars: number; text: string; photoUrls?: string[] } | null;
  canRate: boolean;
  signedIn: boolean;
  limit?: number;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [stars, setStars] = useState(yours?.stars ?? 0);
  const [text, setText] = useState(yours?.text ?? '');
  const [photos, setPhotos] = useState<string[]>(yours?.photoUrls ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = limit ? reviews.slice(0, limit) : reviews;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!stars) { setError('Pick a number of stars.'); return; }
    const wrong = reviewTextProblem(text);
    if (wrong) { setError(wrong); return; }
    setBusy(true);
    setError(null);
    try {
      await api.rateStore(kind, ownerId, { stars, text, photoUrls: photos });
      keepReviewPhotos(photos);
      toast(yours ? 'Rating updated' : 'Thanks for rating');
      setOpen(false);
      onSaved();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      {canRate && signedIn && !open && (
        <div className="svk-rate">
          <span className="svk-rate__what"><b>{yours ? `You rated ${storeName} ${yours.stars}★` : `Rate ${storeName}`}</b>
            <span className="faint">Customers who shipped with them are marked verified.</span></span>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen(true)}>{yours ? 'Edit your rating' : 'Write a rating'}</button>
        </div>
      )}
      {open && (
        <form className="svk-rate svk-rate--form" onSubmit={(event) => void save(event)}>
          <Stars value={stars} size={24} onPick={setStars} />
          <ReviewWords value={text} onChange={setText} max={600} label="Your review"
            placeholder={kind === 'forwarder' ? 'How was it shipping with them? Rates, speed, updates, packing…' : 'How was the work? Finish, communication, turnaround…'} />
          <div className="field"><span>Photos <small className="faint">· optional, up to {REVIEW_PHOTO_MAX}</small></span>
            <ReviewPhotoPicker value={photos} onChange={setPhotos} disabled={busy} /></div>
          {error && <ErrorNotice message={error} />}
          <span className="svk-rate__foot">
            <button type="button" className="btn btn--quiet btn--sm" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn--sm" disabled={busy || !stars || !reviewWordsOk(text)}>{busy ? 'Saving…' : yours ? 'Update rating' : 'Post rating'}</button>
          </span>
        </form>
      )}
      {shown.length === 0 ? (
        <p className="faint">No reviews yet.</p>
      ) : shown.map((review) => (
        <article key={review.id} className="svk-review">
          <span className="svk-review__head">
            <Stars value={review.stars} size={13} /> <b>{review.by}</b>
            {review.verified && <span className="svk-verified"><Icon name="check" size={11} /> Verified</span>}
            {review.mine && <span className="faint">· you</span>}
            <span className="faint">· <ReviewWhen kind={kind}>{timeAgo(review.at)}</ReviewWhen></span>
          </span>
          {review.tag && <span className="svk-ordered">{review.tag}</span>}
          {review.text && <p>{review.text}</p>}
          <ReviewPhotoStrip photos={review.photoUrls} about={storeName} />
        </article>
      ))}
    </div>
  );
}

/**
 * Asking a forwarder for a custom quote: on one of their routes, or a pair of
 * countries they do not list, with what is being sent. The forwarder replies
 * with a rate the customer can ship on until the date they set.
 */
export function QuoteAskSheet({ store, lane, onClose }: {
  store: { kind: StoreKind; ownerId: string; name: string; accent: string; lanes: FreightLane[] };
  lane: FreightLane | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const navigate = useNavigate();
  const [laneId, setLaneId] = useState<string>(lane?.id ?? '');
  const [from, setFrom] = useState(lane?.originCountry ?? 'China');
  const [to, setTo] = useState(lane?.destinationCountry ?? 'India');
  const [mode, setMode] = useState<FreightMode>((lane?.mode as FreightMode) ?? 'air');
  const [what, setWhat] = useState('');
  const [weight, setWeight] = useState('');
  const [battery, setBattery] = useState<BatteryContent>('none');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picked = store.lanes.find((row) => row.id === laneId) ?? null;

  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', close);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', close); document.body.style.overflow = ''; };
  }, [onClose]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!what.trim()) { setError('Say what you are sending.'); return; }
    if (!(Number(weight) > 0)) { setError('Say roughly how many kg you are sending — the rate is per kg.'); return; }
    setBusy(true);
    setError(null);
    try {
      const view = await api.askQuote(store.kind, store.ownerId, {
        laneId: picked?.id ?? null, originCountry: from, destinationCountry: to, mode,
        what, weightKg: Number(weight) || null, battery, notes,
      });
      navigate(`/services/quotes/${store.kind}/${store.ownerId}/${view.quote.id}?sent=1`);
      toast("Request sent. You'll be told when they quote.");
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not send.');
      setBusy(false);
    }
  }

  const countrySelect = (value: string, onChange: (next: string) => void, label: string) => (
    <label className="field"><span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {COUNTRY_CHOICES.map((country) => <option key={country} value={country}>{countryFlag(country)} {country}</option>)}
      </select></label>
  );

  return (
    <div className="svk-sheet" role="dialog" aria-modal="true" aria-label={`Ask ${store.name} for a quote`}>
      <button type="button" className="svk-sheet__scrim" aria-label="Close" onClick={onClose} />
      <form className="svk-sheet__panel" onSubmit={(event) => void submit(event)}>
        <div className="svk-sheet__head">
          <span><span className="faint">{store.name}</span><h2>Ask for a custom quote</h2></span>
          <button type="button" className="btn btn--quiet btn--sm" onClick={onClose} aria-label="Close"><Icon name="close" size={16} /></button>
        </div>
        <div className="svk-sheet__body stack">
          <p className="faint">For a route they do not list, a regular volume, or goods that need a word first. They reply with a rate you can ship on until the date they set — up to three months.</p>
          <label className="field"><span>Route</span>
            <select value={laneId} onChange={(e) => setLaneId(e.target.value)}>
              <option value="">Another route…</option>
              {store.lanes.map((row) => <option key={row.id} value={row.id}>{laneLabel(row)} · {FREIGHT_MODE_LABELS[row.mode as FreightMode]?.label}</option>)}
            </select></label>
          {!picked && (
            <div className="svk-sheet__pair">
              {countrySelect(from, setFrom, 'From')}
              {countrySelect(to, setTo, 'To')}
              <label className="field"><span>Mode</span>
                <select value={mode} onChange={(e) => setMode(e.target.value as FreightMode)}>
                  {(Object.keys(FREIGHT_MODE_LABELS) as FreightMode[]).map((value) => <option key={value} value={value}>{FREIGHT_MODE_LABELS[value].glyph} {FREIGHT_MODE_LABELS[value].label}</option>)}
                </select></label>
            </div>
          )}
          <label className="field"><span>What are you sending?</span>
            <textarea rows={3} value={what} onChange={(e) => setWhat(e.target.value)} placeholder="Boxed figures and model kits, about 20 kg every month." /></label>
          <label className="field"><span>Approximate weight (kg)</span>
            <input inputMode="decimal" required value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="e.g. 20" aria-label="Approximate weight in kg" /></label>
          <div className="field"><span>Batteries</span>
            <div className="svk-sheet__radios" role="radiogroup" aria-label="Batteries">
              {([['none', 'No battery'], ['in_device', 'Inside an item'], ['loose', 'Loose / power bank']] as const).map(([value, label]) => (
                <button key={value} type="button" role="radio" aria-checked={battery === value} className={`chip${battery === value ? ' is-on' : ''}`} onClick={() => setBattery(value)}>{label}</button>
              ))}
            </div>
          </div>
          <label className="field"><span>Anything else</span>
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
          {error && <ErrorNotice message={error} />}
        </div>
        <div className="svk-sheet__foot">
          <span className="faint">The whole team is told at once.</span>
          <button type="submit" className="btn" disabled={busy}>{busy ? 'Sending…' : 'Ask for a quote'}</button>
        </div>
      </form>
    </div>
  );
}

/** Days left on a quote, in words. */
export function expiresIn(quote: Pick<CustomQuote, 'expiresAt'>): string {
  const days = Math.ceil((Date.parse(quote.expiresAt) - Date.now()) / 86_400_000);
  return days <= 1 ? 'expires today' : `${days} days left`;
}

/** A custom quote as a row: the route, the rate once given, and how long it stands. */
export function QuoteRowCard({ quote, usable, side, to }: { quote: CustomQuote; usable: boolean; side: 'store' | 'customer'; to?: string }) {
  const tone = quote.status === 'declined' || quote.status === 'rejected' ? 'danger' : usable ? 'ok' : 'warn';
  const word = usable ? 'Ready to ship on'
    : quote.status === 'quoted' ? (side === 'customer' ? 'Accept or reject' : 'Waiting for the customer')
    : QUOTE_STATUS_LABELS[quote.status];
  const body = (
    <>
      <span className="svk-row__top">
        <span className="svk-row__title">
          <b>{laneLabel(quote.route)}</b>
          <span className="faint">{quote.number} · {side === 'store' ? quote.customerName : quote.storeName} · {timeAgo(quote.updatedAt)}</span>
        </span>
        <span className={`badge badge--${tone}`}>{word}</span>
      </span>
      <span className="svk-row__facts">
        {quote.offer ? <span><b>{formatMoney(quote.offer.ratePerKgMinor)}</b>/kg{quote.offer.minChargeKg ? ` · min ${quote.offer.minChargeKg} kg` : ''}{quote.offer.volumetric ? ` · vol ÷${quote.offer.volumetric.divisor}` : ''}</span>
          : <span className="faint">{quote.ask.what.slice(0, 80)}</span>}
        <span className="faint">{expiresIn(quote)}</span>
        {quote.used > 0 && <span className="faint">{quote.used} {quote.used === 1 ? 'parcel' : 'parcels'} on it</span>}
        {side === 'store' && quote.status === 'asked' && <span className="svk-row__ping">Needs a price</span>}
      </span>
    </>
  );
  return to ? <Link to={to} className="svk-row svk-row--tap">{body}</Link> : <div className="svk-row">{body}</div>;
}

/** A saved address as the one-line form a request keeps. */
function fromSaved(row: ShippingAddress): AddressValue {
  return { name: row.name, phone: row.phone, line: [row.line1, row.line2, row.locality].filter(Boolean).join(', '), city: row.city, state: row.state, pincode: row.pincode };
}

/** The bill for a weighed parcel: the scale photo, the weight, and every line. */
/** The custom quote a parcel is billed on: its number and its terms. */
export function QuoteRateStrip({ quote }: { quote: BillQuote }) {
  return (
    <div className="svk-qrate">
      <span className="svk-qrate__tag"><Icon name="plane" size={12} /> Custom quote {quote.number}</span>
      <span><b>{formatMoney(quote.ratePerKgMinor)}/kg</b></span>
      {quote.minChargeKg > 0 && <span>min {quote.minChargeKg} kg</span>}
      <span>{quote.volumetricDivisor ? `actual or volumetric ÷${quote.volumetricDivisor}, whichever is more` : 'actual weight'}</span>
    </div>
  );
}

export function BillCard({ bill }: { bill: RequestBill }) {
  const [viewing, setViewing] = useState<number | null>(null);
  return (
    <div className="svk-bill">
      <div className="svk-bill__photos">
        {bill.photoUrls.map((url, index) => (
          <button key={url} type="button" className="svk-bill__photo" aria-label="Open the scale photo" onClick={() => setViewing(index)}>
            <img src={url} alt="The parcel on the scale" loading="lazy" decoding="async" />
          </button>
        ))}
      </div>
      {viewing !== null && <Lightbox photos={bill.photoUrls} start={viewing} plain onClose={() => setViewing(null)} />}
      <div className="svk-bill__body">
        {bill.quote && <QuoteRateStrip quote={bill.quote} />}
        <span className="svk-bill__kg"><b>{bill.weightKg} kg</b> on the scale
          {bill.by !== 'actual' && <span className="faint"> · billed {bill.chargeableKg} kg {bill.by === 'volumetric' ? 'by size' : 'minimum'}</span>}
          {bill.box && <span className="faint"> · {bill.box.l}×{bill.box.w}×{bill.box.h} cm</span>}
        </span>
        <div className="svk-estimate">
          {bill.lines.map((line, index) => (
            <span key={`${line.label}-${index}`} className="svk-estimate__line"><span>{line.label}</span><b>{line.minor === 0 ? 'Free' : formatMoney(line.minor)}</b></span>
          ))}
          <span className="svk-estimate__total"><span>To pay</span><b>{formatMoney(bill.totalMinor)}</b></span>
          {bill.overPct ? <span className="faint svk-estimate__note">{bill.overPct}% above the estimate shown at booking</span> : null}
          {bill.note && <span className="faint svk-estimate__note">“{bill.note}” — {bill.byName}</span>}
        </div>
      </div>
    </div>
  );
}

/** An artwork's picture: a photo, or the generated canvas a seeded piece gets. */
export function PieceThumb({ url, label }: { url: string; label: string }) {
  return <Picture url={url} label={label} className="svk-art" />;
}

/** One request as a row in a list, opening wherever `to` says. */
export function RequestRowCard({ request, due, to, side, actions, lotName }: {
  request: ServiceRequest; due: number; to?: string; side: 'store' | 'customer'; actions: RequestAction[]; lotName?: string | null;
}) {
  const body = (
    <>
      <span className="svk-row__top">
        {request.piece && <span className="svk-row__art" aria-hidden="true"><PieceThumb url={request.piece.url} label={request.piece.title} /></span>}
        <span className="svk-row__title">
          {/* A packing desk looks for whose parcel it is; the customer looks for where it is going. */}
          <b>{side === 'store' && request.kind === 'forwarder' && request.origin !== 'link' ? request.customerName : request.origin === 'link' ? request.title : request.subject?.label ?? request.title}</b>
          <span className="faint">
            {[request.kind === 'forwarder' ? null : request.number, side === 'store' ? (request.kind === 'forwarder' && request.origin !== 'link' ? request.subject?.label ?? request.title : request.customerName) : request.storeName, timeAgo(request.updatedAt)].filter(Boolean).join(' · ')}
            {side === 'store' && request.assigneeName ? ` · ${request.assigneeName}` : ''}
          </span>
        </span>
        <RequestBadge request={request} />
      </span>
      <RequestProgress request={request} />
      <span className="svk-row__facts">
        {lotName && <span className="svk-row__lot"><Icon name="box" size={12} /> Lot <b>{lotName}</b></span>}
        <span>{priceWord(request)} <b>{formatMoney(due)}</b></span>
        {request.chargeableKg ? <span><b>{request.chargeableKg}</b> kg</span> : null}
        {request.billing === 'arrival' && awbOf(request) && !(side === 'store' && request.kind === 'forwarder') && <span>AWB <b>{awbOf(request)}</b></span>}
        {request.awbRepeat && <span className="svk-row__ping" title={`Also on ${request.awbRepeat.numbers.join(', ')}`}>AWB used before</span>}
        {side === 'store' && request.payment && !request.payment.confirmedAt && <span className="svk-row__ping">Payment to confirm</span>}
        {side === 'store' && request.coverPayment && !request.coverPayment.confirmedAt && <span className="svk-row__ping">Cover to confirm</span>}
        {side === 'store' && actions.includes('send_refund') && <span className="svk-row__ping">Refund to send</span>}
        {side === 'customer' && request.refund && refundToSend(request.refund) && <span className="svk-row__ping">{formatMoney(request.refund.amountMinor)} coming back</span>}
        {side === 'customer' && request.refund?.sentAt && !request.refund.answer && <span className="svk-row__ping">Did the refund arrive?</span>}
        {side === 'store' && actions.includes('return_cover') && <span className="svk-row__ping">Cover money to send back</span>}
        {side === 'store' && actions.includes('bill') && request.status !== 'billed' && <span className="svk-row__ping">Weigh & bill</span>}
        {side === 'customer' && (actions.includes('pay') || actions.includes('pay_cover')) && <span className="svk-row__ping">Pay now</span>}
        {side === 'customer' && actions.includes('send_in') && <span className="svk-row__ping">Send your parcel</span>}
        {side === 'customer' && actions.includes('address') && needsDelivery(request) && <span className="svk-row__ping">Add delivery address</span>}
        {actions.length > 0 && side === 'store' && !request.payment?.confirmedAt && request.status === 'submitted' && <span className="svk-row__ping">Needs a quote</span>}
        {request.review && <Stars value={request.review.stars} size={12} />}
        {side === 'store' && shipsHome(request) && needsDelivery(request) && !['delivered', 'cancelled', 'declined'].includes(request.status) && <span className="svk-row__noaddr"><Icon name="home" size={12} /> No address yet</span>}
      </span>
    </>
  );
  return to ? <Link to={to} className="svk-row svk-row--tap">{body}</Link> : <div className="svk-row">{body}</div>;
}

/**
 * The moves on a request, for whichever side is looking.
 *
 * Every button comes from the shared move table, so the store never sees a
 * customer's button and neither sees one the server would refuse.
 */
export function RequestActions({ view, team, onChanged }: {
  view: RequestView; team?: TeamRow[]; onChanged: (next: RequestView & { team?: TeamRow[] }) => void;
}) {
  const { request, actions, side } = view;
  const kind = request.kind;
  // The quote is the work itself: cover the customer chose is added on top, so it starts from the estimate without it.
  const [quote, setQuote] = useState(request.quoteMinor ?? Math.max(0, request.estimateMinor - (request.plan?.premiumMinor ?? 0)));
  const [days, setDays] = useState(String(request.turnaroundDays ?? ''));
  const [note, setNote] = useState('');
  const [reference, setReference] = useState('');
  // The transfer screenshot: shrunk and uploaded as soon as it is picked, deleted if the payment is never sent.
  const [shot, setShot] = useState<string | null>(null);
  const [viewShot, setViewShot] = useState<string | null>(null);
  // "Not received": which payment, and what to tell the customer.
  const [rejecting, setRejecting] = useState<'reject_payment' | 'reject_cover' | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  // "I've sent it" starts from the tracking number given on the form.
  const given = (key: 'awb' | 'origin_courier') => {
    const field = request.fields.find((row) => row.key === key);
    const value = field ? request.answers[field.id] : null;
    return request.status === 'booked' && typeof value === 'string' ? value : '';
  };
  const [courier, setCourier] = useState(given('origin_courier'));
  const [awb, setAwb] = useState(given('awb'));
  const [stars, setStars] = useState(0);
  const [review, setReview] = useState('');
  const [reviewPhotos, setReviewPhotos] = useState<string[]>([]);
  // Where it is delivered: the buyer may add or change it until they pay, and paying asks for it if missing.
  const delivery = shipsHome(request) ? deliveryOf(request) : null;
  const missingAddress = side === 'customer' && needsDelivery(request);
  const [address, setAddress] = useState<AddressValue | null>(() => delivery);
  const [editingAddress, setEditingAddress] = useState(false);
  // The buyer's saved addresses: offered first, and a new one is kept there for next time.
  const [book, setBook] = useState<ShippingAddress[] | null>(null);
  const [saveToBook, setSaveToBook] = useState(true);
  const [registered, setRegistered] = useState<{ name: string; phone: string } | null>(null);
  /** Which choice the saved-address menu was last set to: a saved address, 'new', or nothing yet. */
  const [picked, setPicked] = useState('');
  const [adding, setAdding] = useState(false);
  const [addBusy, setAddBusy] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const wantsAddress = side === 'customer' && shipsHome(request) && (missingAddress || editingAddress);
  useEffect(() => {
    if (!wantsAddress || book) return;
    void api.addresses().then((view) => {
      setBook(view.addresses);
      setRegistered(view.registered);
      const first = defaultAddress(view.addresses);
      if (first && missingAddress) setAddress((now) => (now && addressComplete(now) ? now : fromSaved(first)));
      if (first) setPicked(first.id);
      else if (missingAddress) setAddress((now) => now ?? { name: view.registered.name, phone: view.registered.phone, line: '', city: '', state: '', pincode: '' });
    }).catch(() => setBook([]));
  }, [wantsAddress, book, missingAddress]);
  const unsaved = Boolean(address && addressComplete(address) && !(book ?? []).some((row) => fromSaved(row).line === address.line && row.pincode === address.pincode));
  /** Keeps a new delivery address in the buyer's book, quietly: the order does not wait on it. */
  async function remember() {
    if (!saveToBook || !unsaved || !address || (book?.length ?? 0) >= 5) return;
    try {
      await api.addAddress({ label: book?.length ? 'Delivery' : 'Home', name: address.name, phone: address.phone, line1: address.line, city: address.city, state: address.state, pincode: address.pincode, isDefault: !book?.length });
    } catch { /* not worth stopping the payment for */ }
  }
  // The menu shows the saved address the form holds, or "new" once it holds one of its own.
  const matching = address ? (book ?? []).find((row) => fromSaved(row).line === address.line && row.pincode === address.pincode) : undefined;
  const pickValue = matching?.id ?? (picked ? 'new' : '');
  function pickAddress(id: string) {
    if (id === 'new') { setAddError(null); setAdding(true); return; }
    setPicked(id);
    const pick = (book ?? []).find((row) => row.id === id);
    if (pick) setAddress(fromSaved(pick));
  }
  /** A new address from the shipping-details form: kept in the address book, and used for this parcel. */
  async function addNew(value: SavedAddressInput) {
    const full = (book?.length ?? 0) >= 5;
    if (full) {
      setAddress(fromSaved(value as ShippingAddress));
      setPicked('new');
      setAdding(false);
      return;
    }
    setAddBusy(true);
    setAddError(null);
    try {
      const saved = await api.addAddress(value);
      setBook(saved.addresses);
      setAddress(fromSaved(saved.address));
      setPicked(saved.address.id);
      setAdding(false);
    } catch (err) {
      setAddError(err instanceof ApiRequestError ? err.message : 'That address did not save.');
    } finally {
      setAddBusy(false);
    }
  }
  const addModal = adding && (
    <Modal title="Add a new address" onClose={() => setAdding(false)}>
      {(book?.length ?? 0) >= 5 && <p className="faint">Your address book is full (5), so this one is used for this parcel only.</p>}
      <AddressForm
        initial={{ ...emptyAddressInput(registered ?? { name: address?.name ?? '', phone: address?.phone ?? '' }), isDefault: !(book?.length) }}
        registeredPhone={registered?.phone ?? ''} canDefault={(book?.length ?? 0) > 0 && (book?.length ?? 0) < 5}
        busy={addBusy} error={addError} onCancel={() => setAdding(false)} onSave={(value) => void addNew(value)} />
    </Modal>
  );
  const savedPicker = book && book.length === 0 ? (
    <>
      <button type="button" className="btn btn--ghost btn--sm svk-acts__wide" onClick={() => { setAddError(null); setAdding(true); }}>
        <Icon name="plus" size={13} /> Add a new address
      </button>
    </>
  ) : book && book.length > 0 && (
    <>
    <label className="field svk-acts__wide"><span>Deliver to which address</span>
      <select value={pickValue} onChange={(e) => pickAddress(e.target.value)}>
        {!pickValue && <option value="">Choose…</option>}
        {book.map((row) => <option key={row.id} value={row.id}>{row.label || row.name} · {row.line1}, {row.city}</option>)}
        <option value="new">+ Add a new address</option>
      </select></label>
    </>
  );
  const saveBox = unsaved && (book?.length ?? 0) < 5 && (
    <label className="tick svk-acts__wide"><input type="checkbox" checked={saveToBook} onChange={(e) => setSaveToBook(e.target.checked)} /><span>Save to my addresses</span></label>
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const words = actionLabelsFor(request);
  const [calling, setCalling] = useState(false);
  const [restock, setRestock] = useState<boolean | null>(null);
  // What cancelling now gives back, and whether their own piece has to go home first.
  const paid = paidSoFar(request);
  const sendsHome = holdsTheirPiece(request);

  // Paying in parts: how much of it this transfer was.
  const [part, setPart] = useState(false);
  const [partMinor, setPartMinor] = useState(0);
  const payMinor = part ? partMinor : view.left;
  const partOk = !part || (payMinor >= smallestPartMinor(request) && payMinor <= view.left);

  async function act(action: RequestAction, extra: Record<string, unknown> = {}) {
    setBusy(true);
    setError(null);
    try {
      const next = await api.actOnServiceRequest(kind, request.ownerId, request.id, { action, ...(action === 'accept' ? { seenMinor: view.due } : {}), ...extra });
      if (action === 'review') keepReviewPhotos(extra.photoUrls as string[] | undefined);
      setNote('');
      if (action === 'address') setEditingAddress(false);
      onChanged(next);
      // Closed: ask for the rating straight away.
      if (action === 'complete' && side === 'customer') askForReviewsNow();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  }
  const submit = (action: RequestAction, extra: Record<string, unknown> = {}) => (event: FormEvent) => {
    event.preventDefault();
    void act(action, extra);
  };

  const simple = (['receive', 'start', 'deliver', 'complete', 'accept', 'confirm_payment', 'confirm_cover'] as const).filter((action) => actions.includes(action));
  const closes = shipsHome(request) ? parcelClosesAt(request) : null;
  const closesWords = closes ? formatShortDate(closes) : '';
  const saidNot = request.notReceived?.length ?? 0;
  const [cStars, setCStars] = useState(0);
  const [cReview, setCReview] = useState('');

  return (
    <div className="svk-acts stack">
      {addModal}
      {actions.includes('quote') && (
        <form className="svk-acts__form" onSubmit={submit('quote', { quoteMinor: quote, days: Number(days) || undefined, note })}>
          <label className="field"><span>Your price</span><MoneyInput label="Quote" value={quote} onChange={setQuote} /></label>
          <label className="field"><span>Days</span><input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} /></label>
          <label className="field svk-acts__wide"><span>Note to the customer</span>
            <input value={note} onChange={(e) => setNote(e.target.value)}
              placeholder={kind === 'forwarder' ? 'Billed on volumetric 6.2 kg. Flies Saturday.' : 'Includes priming and a gloss coat.'} /></label>
          <span className="svk-acts__wide"><JobFee kind={kind} amountMinor={quote} kg={request.chargeableKg ?? null} terms={request.feeTerms ?? null} /></span>
          <div className="row svk-acts__wide">
            <button type="submit" className="btn" disabled={busy || !quote}>{request.status === 'quoted' ? 'Update quote' : words.quote}</button>
            {actions.includes('decline') && (
              <button type="button" className="btn btn--danger" disabled={busy} onClick={() => void act('decline', { note })}>{words.decline}</button>
            )}
          </div>
        </form>
      )}
      {actions.includes('send_in') && (
        <form className="svk-acts__form" onSubmit={submit('send_in', { courier, awb })}>
          <label className="field"><span>Courier to the warehouse</span><input value={courier} onChange={(e) => setCourier(e.target.value)} placeholder="SF Express" /></label>
          <label className="field"><span>Tracking number / AWB *</span><input value={awb} onChange={(e) => setAwb(e.target.value)} placeholder="On the box" required /></label>
          <button type="submit" className="btn svk-acts__wide" disabled={busy || !awb.trim()}>{words.send_in}</button>
        </form>
      )}
      {actions.includes('pay_cover') && (
        <form className="svk-acts__form" onSubmit={submit('pay_cover', { reference, screenshotUrl: shot })}>
          <label className="field svk-acts__wide"><span>Payment reference for the cover</span>
            <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UPI ref / UTR" /></label>
          <div className="field svk-acts__wide"><span>Payment screenshot *</span><ProofPicker value={shot} onChange={setShot} /></div>
          <button type="submit" className="btn svk-acts__wide" disabled={busy || !shot}>{words.pay_cover} · {formatMoney(view.coverDue)}</button>
        </form>
      )}
      {actions.includes('return_cover') && (
        <form className="svk-acts__form" onSubmit={submit('return_cover', { reference })}>
          <p className="svk-acts__wide">This was called off after {request.customerName} paid {formatMoney(coverToReturnMinor(request))} for the cover. Send it back, then say so here.</p>
          <label className="field svk-acts__wide"><span>Reference of your transfer (optional)</span>
            <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UPI ref / UTR" maxLength={80} /></label>
          <button type="submit" className="btn svk-acts__wide" disabled={busy}>{words.return_cover}</button>
        </form>
      )}
      {request.refund && (
        <div className="svk-acts__wide">
          <StudioRefundPanel refund={request.refund} side={side} studio={request.storeName} customer={request.customerName}
            to={view.refundTo} needsDetails={view.needsRefundDetails} canAsk={actions.includes('ask_details')} busy={busy}
            onAsk={() => void act('ask_details')} onSend={(body) => void act('send_refund', body)} onAnswer={(received) => void act('refund_answer', { received })} />
        </div>
      )}
      {actions.includes('land') && (
        <button type="button" className="btn svk-acts__wide" disabled={busy} onClick={() => void act('land')}>
          {busy ? <Spinner size={14} /> : <Icon name="check" size={14} />} {words.land}
        </button>
      )}
      {actions.includes('bill') && <BillForm request={request} busy={busy} onSend={(extra) => void act('bill', extra)} />}
      {actions.includes('address') && !(missingAddress && actions.includes('pay')) && (
        <div className="svk-deliver">
          <div className="svk-deliver__head">
            <span><span className="faint">Deliver to</span>
              <b>{delivery ? addressLine(delivery) : 'No address yet'}</b></span>
            {!editingAddress && (
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setAddress(delivery); setEditingAddress(true); }}>
                {delivery ? 'Change' : 'Add address'}
              </button>
            )}
          </div>
          {!editingAddress && (
            <p className="faint">
              {request.status === 'billed' ? 'Check it before you pay — it goes out to this address once paid.' : request.work ? 'You can change it here until it ships.' : request.status === 'paid' ? 'Add it and they can send it out.' : 'You can change it here until you pay the bill.'}
            </p>
          )}
          {editingAddress && (
            <form className="stack" onSubmit={(event) => { void remember(); submit('address', { address })(event); }}>
              {savedPicker}
              <AddressInput value={address} onChange={setAddress} />
              {saveBox}
              <div className="row">
                <button type="submit" className="btn btn--sm" disabled={busy || !addressComplete(address)}>{words.address ?? 'Save address'}</button>
                <button type="button" className="btn btn--quiet btn--sm" disabled={busy} onClick={() => setEditingAddress(false)}>Cancel</button>
              </div>
            </form>
          )}
        </div>
      )}
      {side === 'customer' && (actions.includes('pay') || actions.includes('pay_cover')) && /payment has not arrived/.test(request.history[request.history.length - 1]?.note ?? '') && (
        <div className="svk-rejected svk-acts__wide" role="alert">
          <Icon name="bell" size={16} />
          <span><b>{request.storeName} has not received your payment.</b> {request.history[request.history.length - 1]!.note.split(' — ')[1]?.replace(/\.$/, '') ?? 'Check the transfer, then pay again with the screenshot.'}</span>
        </div>
      )}
      {actions.includes('pay') && (
        <form className="svk-acts__form" onSubmit={(event) => { if (!shot) { event.preventDefault(); return; } if (missingAddress) void remember(); submit('pay', { reference, screenshotUrl: shot, ...(missingAddress ? { address } : {}), ...(part ? { amountMinor: payMinor } : {}) })(event); }}>
          {missingAddress && (
            <div className="field svk-acts__wide"><span>Deliver to *</span>
              {savedPicker}
              <AddressInput value={address} onChange={setAddress} />
              {saveBox}
              <span className="field__hint">{pickValue === 'new'
                ? ((book?.length ?? 0) >= 5 ? 'A new address for this parcel. Your address book is full (5), so it is not kept.' : 'A new address — fill it in, and tick "Save to my addresses" to keep it for next time.')
                : book?.length ? 'From your saved addresses — pick another or add a new one above.' : 'Where it goes once you have paid.'}</span></div>
          )}
          {smallestPartMinor(request) < view.left && (
            <div className="field svk-acts__wide">
              <label className="svk-part"><input type="checkbox" checked={part} onChange={(e) => { setPart(e.target.checked); setPartMinor(0); }} /> I paid part of it, not all {formatMoney(view.left)}</label>
              {part && (
                <>
                  <MoneyInput label="How much you paid" value={partMinor} onChange={setPartMinor} />
                  <span className="field__hint">At least {formatMoney(smallestPartMinor(request))}. They go ahead once the rest is paid too.</span>
                </>
              )}
            </div>
          )}
          <label className="field svk-acts__wide"><span>Payment reference</span>
            <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UPI ref / UTR" /></label>
          <div className="field svk-acts__wide"><span>Payment screenshot *</span><ProofPicker value={shot} onChange={setShot} />
            {!shot && <span className="field__hint">Attach the screenshot of your transfer so they can match it.</span>}</div>
          <button type="submit" className="btn svk-acts__wide" disabled={busy || !shot || !partOk || (missingAddress && !addressComplete(address))}>{words.pay} · {formatMoney(payMinor)}</button>
        </form>
      )}
      {actions.includes('ship') && (
        <form className="svk-acts__form" onSubmit={submit('ship', { courier, awb })}>
          <label className="field"><span>Courier</span><input value={courier} onChange={(e) => setCourier(e.target.value)} placeholder="Delhivery" /></label>
          <label className="field"><span>Tracking / AWB</span><input value={awb} onChange={(e) => setAwb(e.target.value)} placeholder="1234567890" /></label>
          <button type="submit" className="btn svk-acts__wide" disabled={busy || !awb.trim()}>{words.ship}</button>
        </form>
      )}
      {(['confirm_payment', 'confirm_cover'] as const).map((action) => {
        const url = actions.includes(action) ? (action === 'confirm_payment' ? request.payment : request.coverPayment)?.screenshotUrl : null;
        return url ? (
          <button key={action} type="button" className="svk-acts__shot svk-acts__wide" onClick={() => setViewShot(url)}>
            <img src={url} alt="Payment screenshot" loading="lazy" decoding="async" />
            <span><b>Payment screenshot</b><span className="faint">Tap to check it before you confirm</span></span>
          </button>
        ) : null;
      })}
      {viewShot && <Lightbox photos={[viewShot]} start={0} plain onClose={() => setViewShot(null)} />}
      {side === 'customer' && shipsHome(request) && request.status === 'shipped' && closes && (
        <p className="faint svk-acts__wide">
          {request.storeDeliveredAt ? `${request.storeName} says it was delivered. ` : ''}
          Got it? Tap “{words.complete}” and it closes now. Not yet? Tap “{words.not_received}” and it stays open {NOT_RECEIVED_EXTRA_DAYS} more days
          {saidNot < NOT_RECEIVED_MAX ? ` (${NOT_RECEIVED_MAX - saidNot} ${NOT_RECEIVED_MAX - saidNot === 1 ? 'time' : 'times'} left)` : ''}. Otherwise it counts as delivered on {closesWords}.
          {saidNot >= NOT_RECEIVED_MAX && ' You have used both extensions — if it still has not come, raise a dispute below.'}
        </p>
      )}
      {simple.length > 0 && (
        <div className="row svk-acts__row">
          {simple.map((action) => (
            <button key={action} type="button" className="btn" disabled={busy} onClick={() => void act(action)}>
              {action === 'confirm_payment' && <Icon name="check" size={14} />} {words[action]}
            </button>
          ))}
          {actions.includes('not_received') && (
            <button type="button" className="btn btn--danger" disabled={busy} onClick={() => void act('not_received')}>
              <Icon name="close" size={14} /> {words.not_received}
            </button>
          )}
          {(['reject_payment', 'reject_cover'] as const).filter((action) => actions.includes(action)).map((action) => (
            <button key={action} type="button" className="btn btn--danger" disabled={busy} aria-expanded={rejecting === action}
              onClick={() => { setRejectNote(''); setRejecting(rejecting === action ? null : action); }}>
              <Icon name="close" size={14} /> {action === 'reject_cover' ? 'Cover not received' : 'Not received'}
            </button>
          ))}
        </div>
      )}
      {rejecting && actions.includes(rejecting) && (
        <form className="svk-acts__form svk-reject" onSubmit={(event) => { event.preventDefault(); void act(rejecting, { note: rejectNote }); }}>
          <label className="field svk-acts__wide"><span>What should they know? (optional)</span>
            <input value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} placeholder="Nothing came in with that reference / ₹500 short" maxLength={300} /></label>
          <p className="faint svk-acts__wide">They are told the money has not arrived, and asked to pay again{rejecting === 'reject_cover' && request.bill ? ' - the cover goes on their bill' : ''}.{rejecting === 'reject_payment' && request.payment?.creditMinor ? ' The store credit it used goes back to them.' : ''}</p>
          <div className="row svk-acts__wide">
            <button type="submit" className="btn btn--danger" disabled={busy}>Tell them it has not arrived</button>
            <button type="button" className="btn btn--quiet" disabled={busy} onClick={() => setRejecting(null)}>Cancel</button>
          </div>
        </form>
      )}
      {actions.includes('review') && (
        <form className="svk-acts__form" onSubmit={submit('review', { stars, text: review, photoUrls: reviewPhotos })}>
          <div className="field svk-acts__wide"><span>How did it go?</span><Stars value={stars} size={26} onPick={setStars} /></div>
          <div className="svk-acts__wide"><ReviewWords value={review} onChange={setReview} rows={2} max={1000} label="A few words for others"
            placeholder={request.kind === 'forwarder' ? 'How fast it came, how it was packed, how well they kept you posted…' : 'How the work turned out, how they kept you posted…'} /></div>
          <div className="field svk-acts__wide"><span>Photos <small className="faint">· optional, up to {REVIEW_PHOTO_MAX}</small></span>
            <ReviewPhotoPicker value={reviewPhotos} onChange={setReviewPhotos} disabled={busy} /></div>
          <button type="submit" className="btn svk-acts__wide" disabled={busy || !stars || !reviewWordsOk(review)}>Post rating</button>
        </form>
      )}
      {actions.includes('review_customer') && (
        <form className="svk-acts__form" onSubmit={submit('review_customer', { stars: cStars, text: cReview })}>
          <div className="field svk-acts__wide"><span>How was {request.customerName} to work with?</span><Stars value={cStars} size={26} onPick={setCStars} /></div>
          <div className="svk-acts__wide"><ReviewWords value={cReview} onChange={setCReview} rows={2} max={1000} label="A few words"
            hint="They see it once they have rated you, or after a week."
            placeholder="Paid on time? Clear about what they wanted? Easy to deal with?" /></div>
          <button type="submit" className="btn svk-acts__wide" disabled={busy || !cStars || !reviewWordsOk(cReview)}>{busy ? <Spinner size={14} /> : null} Post rating</button>
        </form>
      )}
      {/* Once it is agreed, calling it off is the artist's alone, with a reason - and for a piece, what becomes of it. */}
      {actions.includes('decline') && AGREED.includes(request.status) && (calling ? (
        <form className="svk-acts__form" onSubmit={submit('decline', { note, ...(request.work === 'piece' ? { restock } : {}), ...(sendsHome ? { courier, awb } : {}) })}>
          <label className="field svk-acts__wide"><span>Why is this being cancelled</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Damaged, sold at a fair, the customer asked…" />
            <span className="field__hint">{request.customerName || 'The customer'} is told this.</span></label>
          {sendsHome && (
            <>
              <p className="svk-acts__wide">You have {request.customerName}’s piece. Send it back first, then add the tracking number.</p>
              <label className="field"><span>Courier</span><input value={courier} onChange={(e) => setCourier(e.target.value)} placeholder="Delhivery" /></label>
              <label className="field"><span>Tracking / AWB *</span><input value={awb} onChange={(e) => setAwb(e.target.value)} placeholder="1234567890" /></label>
            </>
          )}
          {paid.payments.length > 0 && (
            <p className="notice notice--warn svk-acts__wide">
              {paid.cashMinor > 0 && <>You will owe {request.customerName} <b>{formatMoney(paid.cashMinor)}</b> back. You send it next, with a screenshot. </>}
              {paid.creditMinor > 0 && <>{formatMoney(paid.creditMinor)} of store credit goes back to them at once. </>}
              Cancelling paid orders lowers your reliability score.
            </p>
          )}
          {request.work === 'piece' && <div className="svk-acts__wide"><RestockChoice piece quantity={1} value={restock} onChange={setRestock} /></div>}
          <div className="row svk-acts__wide">
            <button type="submit" className="btn btn--danger" disabled={busy || note.trim().length < 4 || (request.work === 'piece' && restock === null) || (sendsHome && !awb.trim())}>{busy ? 'Cancelling…' : 'Cancel order'}</button>
            <button type="button" className="btn btn--quiet" disabled={busy} onClick={() => setCalling(false)}>Back</button>
          </div>
        </form>
      ) : (
        <button type="button" className="btn btn--quiet btn--sm" disabled={busy} onClick={() => setCalling(true)}>Cancel order</button>
      ))}
      {actions.includes('cancel') && (
        <button type="button" className="btn btn--quiet btn--sm" disabled={busy} onClick={() => void act('cancel')}>{words.cancel}</button>
      )}
      {actions.includes('assign') && team && team.length > 1 && (
        <label className="field svk-acts__assign"><span>Who is on it</span>
          <select value={request.assigneeId ?? ''} disabled={busy} onChange={(e) => void act('assign', { assigneeId: e.target.value || null })}>
            <option value="">Nobody yet</option>
            {team.map((row) => <option key={row.userId} value={row.userId}>{row.name}{row.tag ? ` · ${row.tag}` : ''}</option>)}
          </select>
        </label>
      )}
      {side === 'store' && shipsHome(request) && request.status === 'shipped' && request.tracking && (
        <p className="faint svk-acts__wide">
          {request.storeDeliveredAt ? 'You marked it delivered — we asked ' : 'Waiting for '}{request.customerName} to tap “{words.complete}”. They are reminded daily from day {PARCEL_REMIND_AFTER_DAYS} after dispatch, and it counts as delivered on {closesWords} if nobody raises a problem.
          {saidNot > 0 && ` They said it has not arrived ${saidNot === 1 ? 'once' : `${saidNot} times`}, so it stays open ${saidNot * NOT_RECEIVED_EXTRA_DAYS} days longer.`}
        </p>
      )}
      {error && <ErrorNotice message={error} />}
      {(request.kind === 'forwarder' || request.work || request.refund) && <ParcelDispute request={request} side={side} />}
    </div>
  );
}

/**
 * "Raise a dispute" on a parcel, from either side and at any stage: the
 * category its stage points to is already picked (a wrong bill once billed,
 * "never arrived" once dispatched), and the customer's 10-day auto-close
 * waits while it is open.
 */
function ParcelDispute({ request, side }: { request: ServiceRequest; side: 'store' | 'customer' }) {
  const [open, setOpen] = useState(() => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('dispute') === '1');
  // Called off, there is nothing left to dispute - unless money is still on its way back.
  if (request.status === 'declined' || (request.status === 'cancelled' && !(side === 'customer' && refundPending(request.refund)))) return null;
  const againstId = side === 'customer' ? request.ownerId : request.customerId;
  if (!againstId) return null;
  const codes = side === 'customer' ? PARCEL_CUSTOMER_REASONS : PARCEL_STORE_REASONS;
  const picked = parcelDisputeReason(request, side);
  return (
    <>
      <button type="button" className="btn btn--quiet btn--sm svk-dispute" onClick={() => setOpen(true)}>
        <Icon name="megaphone" size={13} /> Raise a dispute
      </button>
      {open && (
        <RaiseDisputeModal
          target={{ type: 'parcel', id: request.id, parentId: request.storeId, againstId, label: side === 'customer' ? `Parcel ${awbOf(request) || request.number} with ${request.storeName}` : `${request.customerName}'s parcel ${awbOf(request) || request.number}` }}
          reasonChoices={codes.map((code) => ({ code, label: PARCEL_REASON_LABELS[code] ?? code }))}
          initialReason={picked}
          onClose={() => setOpen(false)} />
      )}
    </>
  );
}

/**
 * Weighing a parcel at the destination: the scale's weight and a photo of it
 * (no photo, no bill), the box if it is charged by size, and anything added by
 * hand. The bill is worked out as they type, from the rate it was booked at.
 */
function BillForm({ request, busy, onSend }: {
  request: ServiceRequest; busy: boolean; onSend: (extra: Record<string, unknown>) => void;
}) {
  const uploads = useDraftUploads();
  const [weight, setWeight] = useState(request.bill ? String(request.bill.weightKg) : '');
  const [box, setBox] = useState<Dimensions>(request.bill?.box ?? { l: 0, w: 0, h: 0 });
  const [photos, setPhotos] = useState<string[]>(request.bill?.photoUrls ?? []);
  const [extraLabel, setExtraLabel] = useState('');
  const [extraMinor, setExtraMinor] = useState(0);
  const [note, setNote] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kg = Number(weight) || 0;
  const hasBox = box.l > 0 && box.w > 0 && box.h > 0;
  const domesticRate = request.rate?.domesticPerKgMinor ?? 0;
  const [domestic, setDomestic] = useState(false);
  const [domesticEdit, setDomesticEdit] = useState<number | null>(null);
  const domesticMinor = domesticEdit ?? Math.round(domesticRate * kg);
  const added = [
    ...(domestic && domesticMinor ? [{ label: `Domestic shipping · ${kg} kg`, minor: domesticMinor }] : []),
    ...(extraLabel.trim() && extraMinor ? [{ label: extraLabel.trim(), minor: extraMinor }] : []),
  ];
  const preview = kg > 0 ? billFor(request, kg, hasBox ? box : null, added) : null;
  const freightRate = request.rate?.ratePerKgMinor ?? 0;
  const quoted = billQuote(request);
  const fee = preview && request.feeTerms ? platformFee(request.feeTerms, { amountMinor: preview.totalMinor, kg: preview.chargeableKg }) : null;

  async function pick(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    setError(null);
    try {
      const urls: string[] = [];
      for (const file of [...files].slice(0, 4 - photos.length)) urls.push((await uploads.upload(await shrink(file))).url);
      setPhotos((now) => [...now, ...urls].slice(0, 4));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That photo did not upload.');
    } finally {
      setUploading(false);
    }
  }

  return (
    <form className="svk-acts__form svk-billform" onSubmit={(event) => {
      event.preventDefault();
      onSend({ weightKg: kg, box: hasBox ? box : null, photoUrls: photos, added, note });
    }}>
      <h3 className="svk-acts__wide">{request.bill ? 'Change the bill' : 'Arrived? Weigh it and send the bill'}</h3>
      {quoted && <span className="svk-acts__wide"><QuoteRateStrip quote={quoted} /></span>}
      <label className="field"><span>Weight on the scale (kg)</span>
        <input inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="6.4" required /></label>
      {preview && freightRate > 0 && (
        <p className="svk-billform__calc svk-acts__wide">{preview.chargeableKg} kg{preview.by !== 'actual' ? ` (${preview.by})` : ''} × {formatMoney(freightRate)}/kg{quoted ? ' quoted' : ''} = <b>{formatMoney(Math.round(freightRate * preview.chargeableKg))}</b></p>
      )}
      <div className="field"><span>Box (cm) · if charged by size</span>
        <span className="svk-billform__box">
          {(['l', 'w', 'h'] as const).map((side) => (
            <DecimalInput key={side} aria-label={side === 'l' ? 'Length' : side === 'w' ? 'Width' : 'Height'} placeholder={side.toUpperCase()}
              value={box[side]} onChange={(next) => setBox({ ...box, [side]: next })} />
          ))}
        </span>
      </div>
      <div className="field svk-acts__wide"><span>Photo of the parcel on the scale <b>· required</b></span>
        <div className="svk-billform__photos">
          {photos.map((url) => (
            <span key={url} className="svk-billform__photo">
              <img src={url} alt="" loading="lazy" decoding="async" />
              <button type="button" aria-label="Remove photo" onClick={() => { uploads.discard(url); setPhotos(photos.filter((row) => row !== url)); }}><Icon name="close" size={12} /></button>
            </span>
          ))}
          {photos.length < 4 && (
            <label className={`svk-billform__add${uploading ? ' is-busy' : ''}`}>
              <input type="file" accept="image/*" capture="environment" multiple disabled={uploading} onChange={(e) => void pick(e.target.files)} />
              <Icon name="camera" size={18} /><span>{uploading ? 'Uploading…' : 'Add photo'}</span>
            </label>
          )}
        </div>
      </div>
      <label className="field"><span>Anything added</span><input value={extraLabel} onChange={(e) => setExtraLabel(e.target.value)} placeholder="Duty at actuals" /></label>
      <label className="field"><span>Amount</span><MoneyInput label="Amount added" value={extraMinor} onChange={setExtraMinor} /></label>
      <label className="tick svk-acts__wide">
        <input type="checkbox" checked={domestic} onChange={(e) => { setDomestic(e.target.checked); setDomesticEdit(null); }} />
        <span>Domestic shipping in India <span className="faint">{domesticRate > 0 ? `· ${formatMoney(domesticRate)}/kg` : '· no rate set on this route'}</span></span>
      </label>
      {domestic && (
        <div className="field svk-acts__wide"><span>Domestic shipping amount</span>
          <MoneyInput label="Domestic shipping amount" value={domesticMinor} onChange={setDomesticEdit} />
          {domesticRate > 0 && kg > 0 && <p className="svk-billform__calc">{kg} kg × {formatMoney(domesticRate)}/kg = <b>{formatMoney(Math.round(domesticRate * kg))}</b></p>}
        </div>
      )}
      <label className="field svk-acts__wide"><span>Note to the customer</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Repacked to cut the size." /></label>
      {preview && (
        <div className="svk-estimate svk-acts__wide">
          {preview.lines.map((line, index) => (
            <span key={`${line.label}-${index}`} className="svk-estimate__line"><span>{line.label}</span><b>{line.minor === 0 ? 'Free' : formatMoney(line.minor)}</b></span>
          ))}
          <span className="svk-estimate__total"><span>Bill</span><b>{formatMoney(preview.totalMinor)}</b></span>
        </div>
      )}
      {fee && request.feeTerms?.perKgMinor ? (
        <p className="svk-billform__fee svk-acts__wide">
          You need to pay {formatMoney(request.feeTerms.perKgMinor)} × {preview!.chargeableKg} kg = <b>{formatMoney(fee.feeMinor)}</b> to Figmark as fees{fee.gstMinor > 0 ? ` (+ ${formatMoney(fee.gstMinor)} GST)` : ''}. It goes on your statement like the fee on a sale.
        </p>
      ) : null}
      {error && <span className="svk-acts__wide"><ErrorNotice message={error} /></span>}
      <button type="submit" className="btn svk-acts__wide" disabled={busy || uploading || !kg || photos.length === 0}>
        {photos.length === 0 ? 'Add the scale photo to send' : `Send the bill${preview ? ` · ${formatMoney(preview.totalMinor)}` : ''}`}
      </button>
    </form>
  );
}

/**
 * The one timeline of a request. A customer sees the company's moves under the
 * company's name; the store's own team sees which person made each one.
 */
/**
 * "Paid ₹10,150" as a link that opens the transfer screenshot, when there is one.
 * Anything else passed through stays plain text.
 */
export function PaidLink({ payment, children }: { payment: RequestPayment | null | undefined; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const url = payment?.screenshotUrl;
  if (!url) return <>{children}</>;
  return (
    <>
      <button type="button" className="svk-paidlink" onClick={() => setOpen(true)} title="See the payment screenshot">
        {children} <Icon name="image" size={12} />
      </button>
      {open && <Lightbox photos={[url]} start={0} plain onClose={() => setOpen(false)} />}
    </>
  );
}

export function RequestLog({ request, side = 'store' }: { request: ServiceRequest; side?: 'store' | 'customer' }) {
  // The company speaks, not the person on its team: both sides see the company's name for its moves.
  const who = (event: ServiceRequest['history'][number]) => (event.by !== request.customerId && event.by !== 'system' ? request.storeName : event.byName);
  // Only the latest "Paid" line is the claim the screenshot belongs to: one taken back earlier has none.
  const lastIndex = (match: RegExp) => request.history.map((event) => match.test(event.note)).lastIndexOf(true);
  const payAt = request.payment ? lastIndex(/^Paid ₹/) : -1;
  const coverAt = request.coverPayment ? lastIndex(/^Paid the cover ₹/) : -1;
  const note = (event: ServiceRequest['history'][number], index: number) => {
    const linked = index === payAt ? { match: /^Paid ₹[\d,.]+/, payment: request.payment } : index === coverAt ? { match: /^Paid the cover ₹[\d,.]+/, payment: request.coverPayment } : null;
    const head = linked ? event.note.match(linked.match)?.[0] : undefined;
    if (!linked || !head || !linked.payment?.screenshotUrl) return event.note;
    return <><PaidLink payment={linked.payment}>{head}</PaidLink>{event.note.slice(head.length)}</>;
  };
  return (
    <ol className="svk-log">
      {request.history.map((event, index) => ({ event, index })).reverse().map(({ event, index }) => (
        <li key={`${event.at}-${index}`}><span><b>{who(event)}</b> {note(event, index)}</span><span className="faint">{timeAgo(event.at)}</span></li>
      ))}
    </ol>
  );
}

/* ── The channel ─────────────────────────────────────────────────────── */

/**
 * A store's channel: the company's announcements, its team talking as
 * themselves under their tags, and customers asking. Members choose, per
 * message, whether they are speaking for the company - when the owner lets them.
 */
export function StoreChannel({ kind, ownerId, storeName, accentLogo }: { kind: StoreKind; ownerId: string; storeName: string; accentLogo?: ReactNode }) {
  const toast = useToast();
  const { user } = useSession();
  const [view, setView] = useState<ChannelView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [asCompany, setAsCompany] = useState(false);
  const [share, setShare] = useState(false);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    try {
      setView(await api.storeChannel(kind, ownerId));
      // The Social channel list counts what is new here since this moment.
      markSeen(`${kind}:${ownerId}`);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load the channel.');
    }
  }, [kind, ownerId]);

  useEffect(() => { void load(); }, [load]);
  // The newest message, in view inside the channel's own list - never by scrolling the page,
  // which would drag a store page down to its channel the moment it opens. Earlier messages
  // land above instead, and the one being read stays where it was.
  const hold = useRef<number | null>(null);
  useLayoutEffect(() => {
    const list = end.current?.parentElement;
    if (!list || list.scrollHeight <= list.clientHeight) return;
    list.scrollTop = hold.current === null ? list.scrollHeight : list.scrollHeight - hold.current;
    hold.current = null;
  }, [view?.messages.length]);
  const [loadingOlder, setLoadingOlder] = useState(false);
  async function loadOlder() {
    if (!view?.older) return;
    setLoadingOlder(true);
    try {
      const page = await api.storeChannel(kind, ownerId, view.older);
      const list = end.current?.parentElement;
      hold.current = list ? list.scrollHeight - list.scrollTop : null;
      setView((current) => {
        if (!current) return current;
        const held = new Set(current.messages.map((message) => message.id));
        return { ...current, messages: [...page.messages.filter((message) => !held.has(message.id)), ...current.messages], older: page.older };
      });
    } catch (err) {
      toast(err instanceof ApiRequestError ? err.message : 'Could not load earlier messages. Try again.', 'error');
    } finally {
      setLoadingOlder(false);
    }
  }
  useEffect(() => { if (view?.me?.canSpeakAsCompany) setAsCompany(true); }, [view?.me?.canSpeakAsCompany]);

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const { message } = await api.postStoreChannel(kind, ownerId, { body: draft, asCompany, announcement: asCompany && share, toSocial: asCompany && share });
      setView((current) => current ? { ...current, messages: [...current.messages, message] } : current);
      setDraft('');
      setShare(false);
      toast('Posted.');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not send.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(message: ChannelMessage) {
    try {
      await api.deleteStoreChannel(kind, ownerId, message.id);
      setView((current) => current ? { ...current, messages: current.messages.filter((row) => row.id !== message.id) } : current);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not go.');
    }
  }

  if (!view) return error ? <ErrorNotice message={error} /> : <div className="svk-channel svk-channel--loading" aria-busy="true" />;
  const me = view.me;

  return (
    <section className="svk-channel" aria-label={`${storeName} channel`}>
      <div className="svk-channel__list">
        {view.messages.length === 0 && (
          <EmptyState icon={<Icon name="forum" size={24} />} title="Nothing said yet">
            {me?.isMember ? 'Post an update, a cut-off date, a new route.' : 'Ask the team anything — they are all told.'}
          </EmptyState>
        )}
        {view.older && (
          <button type="button" className="btn btn--sm btn--ghost" style={{ justifySelf: 'center' }} disabled={loadingOlder} onClick={() => void loadOlder()}>
            {loadingOlder ? 'Loading…' : 'Earlier messages'}
          </button>
        )}
        {view.messages.map((message) => (
          <article key={message.id} className={`svk-msg svk-msg--${message.voice}${message.announcement ? ' is-announce' : ''}${message.authorId === user?.id ? ' is-mine' : ''}`}>
            <span className="svk-msg__head">
              {message.voice === 'company' && accentLogo}
              <b>{message.authorName}</b>
              {message.voice === 'company' && <span className="svk-tag svk-tag--company">Company</span>}
              {message.tag && <span className="svk-tag">{message.tag}</span>}
              {message.postId ? (
                <Link to={`/social/p/${encodeURIComponent(message.storeId)}/${encodeURIComponent(message.postId)}`} className="svk-tag svk-tag--announce">
                  <Icon name="megaphone" size={11} /> On Social
                </Link>
              ) : message.announcement && <span className="svk-tag svk-tag--announce"><Icon name="megaphone" size={11} /> Announcement</span>}
              <span className="faint">{timeAgo(message.createdAt)}</span>
              {(message.authorId === user?.id || me?.moderates) && (
                <button type="button" className="svk-msg__del" aria-label="Remove message" onClick={() => void remove(message)}><Icon name="trash" size={12} /></button>
              )}
            </span>
            <p>{message.body}</p>
          </article>
        ))}
        <div ref={end} />
      </div>
      {me ? (
        <form className="svk-channel__compose" onSubmit={(event) => void send(event)}>
          {me.canSpeakAsCompany && (
            <div className="svk-channel__voice" role="radiogroup" aria-label="Post as">
              <button type="button" role="radio" aria-checked={asCompany} className={asCompany ? 'is-on' : ''} onClick={() => setAsCompany(true)}>As {storeName}</button>
              <button type="button" role="radio" aria-checked={!asCompany} className={!asCompany ? 'is-on' : ''} onClick={() => setAsCompany(false)}>
                As me{me.tag ? ` · ${me.tag}` : ''}
              </button>
              {asCompany && (
                <label className="svk-channel__announce">
                  <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} /> Also post to Social
                </label>
              )}
            </div>
          )}
          <div className="svk-channel__send">
            <textarea rows={1} value={draft} maxLength={CHANNEL_MAX_CHARS} onChange={(e) => setDraft(e.target.value)}
              placeholder={me.isMember ? (asCompany ? `Post as ${storeName}…` : 'Say something to the team and customers…') : `Ask ${storeName} something…`}
              aria-label="Message" onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(e as unknown as FormEvent); } }} />
            <button type="submit" className="btn" disabled={busy || !draft.trim()} aria-label="Send"><Icon name="send" size={15} /></button>
          </div>
          {error && <ErrorNotice message={error} />}
        </form>
      ) : <p className="faint svk-channel__signin"><Link to="/">Sign in</Link> to join the conversation.</p>}
    </section>
  );
}
