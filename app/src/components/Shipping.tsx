import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  INDIAN_STATES, addressLines, addressProblems, defaultAddress, shortPlace, stateForPin,
  type AddressField,
  type AddressChangeRequest, type AddressInput, type OrderPlaces, type OrderShipTo, type ShippingAddress,
} from '@shared/shipping';
import { ApiRequestError, api, type AddressBook, type PinPlace } from '../api';
import { formatMoney, timeAgo } from '../format';
import { Icon } from './Icon';
import { SkelInline } from './PageSkeletons';
import { Select } from './Select';
import { ErrorNotice, LoadFailed, Modal } from './ui';
import '../styles/Shipping.css';

/**
 * Shipping details, wherever they show: the form for one address, an address
 * as a card, the picker on an order, and "where orders come from".
 */

const message = (err: unknown, fallback: string) => (err instanceof ApiRequestError ? err.message : fallback);

export function emptyAddressInput(registered: { name: string; phone: string; pincode?: string }): AddressInput {
  return {
    label: 'Home', name: registered.name, phone: registered.phone, altPhone: '',
    line1: '', line2: '', locality: '', city: '', state: '', pincode: registered.pincode ?? '', isDefault: false,
  };
}

/**
 * What a PIN code says, looked up once six digits are typed: the state at
 * once from its first digits, then the city and the localities from India Post.
 */
export function usePinPlace(pin: string): { place: PinPlace | null; finding: boolean } {
  const [place, setPlace] = useState<PinPlace | null>(null);
  const [finding, setFinding] = useState(false);
  useEffect(() => {
    if (!/^[1-9]\d{5}$/.test(pin)) { setPlace(null); setFinding(false); return; }
    let live = true;
    const state = stateForPin(pin);
    setPlace({ pincode: pin, state, city: null, localities: [], source: 'prefix' });
    setFinding(true);
    api.pinPlace(pin)
      .then((found) => { if (live) setPlace(found); })
      .catch(() => undefined)
      .finally(() => { if (live) setFinding(false); });
    return () => { live = false; };
  }, [pin]);
  return { place, finding };
}

/** One address, typed in. Locality, city, state and PIN are separate on purpose: Insights counts by them. */
export function AddressForm({ initial, registeredPhone, onSave, onCancel, busy, error, canDefault = true }: {
  initial: AddressInput;
  registeredPhone: string;
  onSave: (value: AddressInput) => void;
  onCancel: () => void;
  busy: boolean;
  error: string | null;
  canDefault?: boolean;
}) {
  const [v, setV] = useState<AddressInput>(initial);
  const [showAlt, setShowAlt] = useState(Boolean(initial.altPhone));
  // Every problem at once, after the first Save press, and kept up to date as
  // each is fixed - never one error per press.
  const [tried, setTried] = useState(false);
  const problems = tried ? addressProblems(v) : {};
  const set = (key: keyof AddressInput) => (event: { target: { value: string } }) => setV((now) => ({ ...now, [key]: event.target.value }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    // Shown in a popup over another form (a payment, a booking): its Save must not submit that one too.
    event.stopPropagation();
    setTried(true);
    const found = addressProblems(v);
    const first = Object.keys(found)[0];
    if (first) {
      (event.currentTarget as HTMLFormElement).querySelector<HTMLElement>(`[data-field="${first}"]`)?.focus();
      return;
    }
    onSave(v);
  };
  /** The PIN comes first: the state, city and area are filled in from it. */
  const setPin = (raw: string) => {
    const pincode = raw.replace(/\D/g, '').slice(0, 6);
    setV((now) => ({ ...now, pincode }));
  };
  const { place, finding } = usePinPlace(v.pincode ?? '');
  // What the PIN last filled in: a field still holding that (or nothing) follows a new PIN; one typed over is left be.
  const filled = useRef<{ city: string; state: string; locality: string }>({ city: '', state: '', locality: '' });
  useEffect(() => {
    if (!place) return;
    setV((now) => {
      const next = { ...now };
      const follows = (key: 'city' | 'state' | 'locality') => !now[key] || now[key] === filled.current[key];
      if (place.state && follows('state')) { next.state = place.state; filled.current.state = place.state; }
      if (place.city && follows('city')) { next.city = place.city; filled.current.city = place.city; }
      const only = place.localities.length === 1 ? place.localities[0]! : '';
      if (follows('locality') && (only || filled.current.locality)) { next.locality = only; filled.current.locality = only; }
      return next;
    });
  }, [place]);
  const areas = place?.localities ?? [];
  const problem = (field: AddressField) => problems[field]
    ? <span className="field__error" role="alert">{problems[field]}</span>
    : null;
  const bad = (field: AddressField) => (problems[field] ? { 'aria-invalid': true as const } : {});
  const count = Object.keys(problems).length;

  return (
    <form className="stack shipform" onSubmit={submit} noValidate>
      {error && <ErrorNotice message={error} />}
      {count > 1 && <ErrorNotice message={`${count} things to fix before this address can be saved - each is marked below.`} />}
      <div className="shipform__labels" role="radiogroup" aria-label="Save as">
        {['Home', 'Office', 'Other'].map((label) => (
          <button key={label} type="button" role="radio" aria-checked={v.label === label}
            className={`chip${v.label === label ? ' is-on' : ''}`} onClick={() => setV((now) => ({ ...now, label }))}>{label}</button>
        ))}
      </div>
      <label className="field"><span>Receiver's name</span>
        <input data-field="name" {...bad('name')} value={v.name ?? ''} onChange={set('name')} autoComplete="name" required maxLength={80} />
        {problem('name')}
      </label>
      <label className="field"><span>Phone for delivery</span>
        <input data-field="phone" {...bad('phone')} value={v.phone ?? ''} onChange={set('phone')} inputMode="tel" autoComplete="tel" required maxLength={16} />
        {problem('phone')}
        <span className="field__hint">
          {registeredPhone && v.phone === registeredPhone ? 'Your registered number. Change it if the courier should call someone else.' : 'The courier calls this number.'}
        </span>
      </label>
      {showAlt ? (
        <label className="field"><span>Another phone (optional)</span>
          <input data-field="altPhone" {...bad('altPhone')} value={v.altPhone ?? ''} onChange={set('altPhone')} inputMode="tel" maxLength={16} />
          {problem('altPhone')}
        </label>
      ) : (
        <button type="button" className="btn btn--quiet shipform__alt" onClick={() => setShowAlt(true)}>
          <Icon name="plus" size={14} /> Add another phone number
        </button>
      )}
      <label className="field"><span>PIN code</span>
        <input data-field="pincode" {...bad('pincode')} value={v.pincode ?? ''} onChange={(event) => setPin(event.target.value)}
          inputMode="numeric" autoComplete="postal-code" required maxLength={6} placeholder="6 digits" />
        {problem('pincode') ?? <span className="field__hint">
          {finding ? 'Finding the place…' : place?.city ? `${place.city}, ${place.state ?? ''} — filled in below. Change anything that is off.`
            : place?.state ? `${place.state} — type the city below.` : 'Type the PIN first: the city and state fill themselves in.'}
        </span>}
      </label>
      <div className="field-row">
        <label className="field"><span>City</span>
          <input data-field="city" {...bad('city')} value={v.city ?? ''} onChange={set('city')} autoComplete="address-level2" required maxLength={60} />
          {problem('city')}
        </label>
        <label className="field"><span>State</span>
          <Select value={v.state ?? ''} onChange={(event) => setV((now) => ({ ...now, state: event.target.value }))} aria-label="State">
            <option value="">Choose the state</option>
            {INDIAN_STATES.map((state) => <option key={state} value={state}>{state}</option>)}
          </Select>
          {problem('state')}
        </label>
      </div>
      <label className="field"><span>Locality / area</span>
        <input data-field="locality" {...bad('locality')} value={v.locality ?? ''} onChange={set('locality')} autoComplete="address-level3" required maxLength={80}
          list={areas.length > 1 ? 'shipform-areas' : undefined} />
        {areas.length > 1 && <datalist id="shipform-areas">{areas.map((area) => <option key={area} value={area} />)}</datalist>}
        {problem('locality')}
        {areas.length > 1 && !areas.includes(v.locality ?? '') && (
          <span className="shipform__areas">
            {areas.slice(0, 8).map((area) => (
              <button key={area} type="button" className="chip" onClick={() => setV((now) => ({ ...now, locality: area }))}>{area}</button>
            ))}
          </span>
        )}
      </label>
      <label className="field"><span>House / flat, building, street</span>
        <input data-field="line1" {...bad('line1')} value={v.line1 ?? ''} onChange={set('line1')} autoComplete="address-line1" required maxLength={160} />
        {problem('line1')}
      </label>
      <label className="field"><span>Landmark (optional)</span>
        <input value={v.line2 ?? ''} onChange={set('line2')} autoComplete="address-line2" maxLength={160} />
      </label>
      {canDefault && (
        <label className="shipform__check">
          <input type="checkbox" checked={Boolean(v.isDefault)} onChange={(event) => setV((now) => ({ ...now, isDefault: event.target.checked }))} />
          Use this as my default address
        </label>
      )}
      <div className="shipform__actions">
        <button type="button" className="btn btn--quiet" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="submit" className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save address'}</button>
      </div>
    </form>
  );
}

/** An address as it reads on a parcel. */
export function AddressText({ address, compact = false }: { address: ShippingAddress | OrderShipTo; compact?: boolean }) {
  return (
    <div className={`shipaddr${compact ? ' shipaddr--compact' : ''}`}>
      <b className="shipaddr__name">{address.name}</b>
      {addressLines(address).map((line) => <span key={line}>{line}</span>)}
      <span className="shipaddr__phone">
        <Icon name="phone" size={12} /> {address.phone}{address.altPhone ? ` · ${address.altPhone}` : ''}
      </span>
    </div>
  );
}

/**
 * Where this order goes, for the buyer: the address on it, and a way to send
 * it somewhere else until it is dispatched.
 */
export function ShipToPicker({ orderId, shipTo, check = null, change = null, offers = [], locked: closed, sent = closed, packing = false, chatHref = null, onChanged }: {
  orderId: string;
  shipTo: OrderShipTo | null | undefined;
  /** The shop asking whether this address can be shipped to, and the answer. */
  check?: { askedAt: string; confirmedAt: string | null } | null;
  /** The buyer's request to send it elsewhere, while an offer ties it to other items. */
  change?: AddressChangeRequest | null;
  /** Offers on this order that come from buying several items together. */
  offers?: string[];
  /** It really went out; a called-off order is closed without that. */
  sent?: boolean;
  /** Dispatched or closed: shown, not changed. */
  locked: boolean;
  /** The shop has it packed to this address, but has not finished sending it: no change, and no word of a dispatch. */
  packing?: boolean;
  /** The conversation with the shop, when it has one. */
  chatHref?: string | null;
  onChanged: (next: OrderShipTo | null) => void;
}) {
  const locked = closed || packing;
  const [book, setBook] = useState<AddressBook | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /* The shop's offer needs these items to ship together: moving one is asked, not done. */
  const [tied, setTied] = useState<{ address: ShippingAddress; offers: string[]; together: string[]; shop: string } | null>(null);
  const [requested, setRequested] = useState<AddressChangeRequest | null>(null);
  const [bookFailed, setBookFailed] = useState(false);
  const loadBook = () => {
    setBookFailed(false);
    void api.addresses().then(setBook).catch(() => setBookFailed(true));
  };
  useEffect(loadBook, []);
  const request = requested ?? change;
  const pending = request?.status === 'pending' ? request : null;

  // A checkout with no address yet: it will take the default when placed.
  const shown: ShippingAddress | OrderShipTo | null = shipTo ?? defaultAddress(book?.addresses);
  const choose = async (address: ShippingAddress) => {
    setBusy(true);
    setError(null);
    try {
      const answer = await api.orderShipTo(orderId, address.id);
      onChanged(answer.shipTo);
      setChoosing(false);
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'offer_together') {
        const detail = err.detail ?? {};
        setTied({
          address,
          offers: Array.isArray(detail.offers) ? detail.offers.map(String) : offers,
          together: Array.isArray(detail.together) ? detail.together.map(String) : [],
          shop: typeof detail.shop === 'string' ? detail.shop : 'the shop',
        });
      } else {
        setError(message(err, 'Could not change the address.'));
      }
    } finally {
      setBusy(false);
    }
  };

  const askShop = async () => {
    if (!tied) return;
    setBusy(true);
    setError(null);
    try {
      const answer = await api.shipToRequest(orderId, tied.address.id);
      setRequested(answer.addressChange ?? null);
      setTied(null);
      setChoosing(false);
    } catch (err) {
      setError(message(err, 'The request did not send. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.addressCheck(orderId, 'confirm');
      onChanged(shipTo ?? null);
    } catch (err) {
      setError(message(err, 'Could not confirm the address.'));
    } finally {
      setBusy(false);
    }
  };
  const asked = Boolean(check?.askedAt && !check.confirmedAt && !locked);

  return (
    <section className={`card card--pad shipto${asked ? ' shipto--asked' : ''}`} aria-label="Delivery address">
      {asked && (
        <div className="shipcheck__ask-buyer" role="status">
          {shipTo ? (
            <>
              <b>The shop asked you to confirm this address</b>
              <span>Is it correct, and can parcels be delivered here? Confirm it, or change it for this order.</span>
            </>
          ) : (
            <>
              <b>The shop needs your delivery address</b>
              <span>Choose where this order should go, so the shop can ship it.</span>
            </>
          )}
          {error && !choosing && <ErrorNotice message={error} />}
          <div className="shipcheck__btns">
            {shipTo ? (
              <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void confirm()}>
                <Icon name="check" size={14} /> Yes, ship here
              </button>
            ) : book && book.addresses.length > 0 ? (
              <button type="button" className="btn btn--sm" disabled={busy} onClick={() => setChoosing(true)}>
                <Icon name="truck" size={14} /> Choose an address
              </button>
            ) : (
              <Link className="btn btn--sm" to="/shipping"><Icon name="plus" size={14} /> Add an address</Link>
            )}
            {shipTo && book && book.addresses.length > 0 && (
              <button type="button" className="btn btn--sm btn--quiet" disabled={busy} onClick={() => setChoosing(true)}>Use another address</button>
            )}
          </div>
        </div>
      )}
      <header className="shipto__head">
        <span className="shipto__icon" aria-hidden="true"><Icon name="truck" size={15} /></span>
        <h2 className="shipto__title">Deliver to{shown && 'label' in shown && shown.label ? <span className="badge">{shown.label}</span> : null}</h2>
        {!locked && book && book.addresses.length > 0 && (
          <button type="button" className="btn btn--sm btn--quiet" onClick={() => setChoosing(true)}>Change</button>
        )}
      </header>
      {shown ? <AddressText address={shown} /> : bookFailed ? <LoadFailed what="your addresses" onRetry={loadBook} /> : !book ? <SkelInline w="70%" /> : (
        <p className="muted shipto__none">
          No delivery address yet. <Link to="/shipping">Add one</Link> so the shop knows where to send it.
        </p>
      )}
      {!shipTo && shown && !locked && <small className="muted">Your default address - it goes on the order when you pay.</small>}
      {sent && shipTo && <small className="muted">Dispatched to this address.</small>}
      {packing && !closed && <small className="muted">The shop is getting this ready to send, so the address can no longer change.</small>}
      {!locked && check?.confirmedAt && <small className="shipcheck shipcheck--ok"><Icon name="check" size={13} /> You confirmed this address for the shop.</small>}
      {!locked && pending && (
        <p className="shipreq" role="status">
          <Icon name="bell" size={14} />
          <span>You asked the shop to send this to <b>{pending.shipTo.label}</b> ({shortPlace(pending.shipTo)}) {timeAgo(pending.requestedAt)}. It changes if they say yes{chatHref && <> - <Link to={chatHref}>see the chat</Link></>}.</span>
        </p>
      )}
      {!locked && request?.status === 'declined' && request.decidedAt && (
        <p className="shipreq shipreq--no"><Icon name="close" size={14} /> <span>The shop could not send it to {request.shipTo.label} on its own, so it stays here.</span></p>
      )}
      {!locked && request?.status === 'accepted' && request.decidedAt && (
        <p className="shipreq shipreq--ok"><Icon name="check" size={14} /> <span>The shop agreed to send it to {request.shipTo.label} on its own.</span></p>
      )}
      {choosing && book && (
        <Modal title={tied ? 'This order has an offer' : 'Deliver this order to'} onClose={() => { setChoosing(false); setTied(null); }}>
          {tied ? (
            <div className="stack offeralert">
              <div className="offeralert__head" role="alert">
                <span className="offeralert__icon" aria-hidden="true"><Icon name="tag" size={18} /></span>
                <p>
                  <b>{tied.offers.join(' and ')}</b> on this order comes from buying it with your other {tied.together.length === 1 ? 'item' : 'items'} from {tied.shop}, shipped together.
                  Sending it to {tied.address.label} splits the parcel, so it is the shop's call.
                </p>
              </div>
              {tied.together.length > 0 && (
                <ul className="offeralert__list" aria-label="Ships together with">
                  {tied.together.map((name) => <li key={name}><Icon name="box" size={13} /> {name}</li>)}
                </ul>
              )}
              <div className="offeralert__msg">
                <small>We will send the shop this message, with Yes and No for them to answer:</small>
                <p>Hi, could you send this order to a different address, on its own? {tied.address.label}: {shortPlace(tied.address)}.
                  I know {tied.offers.join(' and ')} came from buying these items together. Is that still possible?</p>
              </div>
              <p className="muted offeralert__note">Nothing changes until they say yes. If they say no, the order keeps its address and its offer.</p>
              {error && <ErrorNotice message={error} />}
              <div className="offeralert__btns">
                <button type="button" className="btn" disabled={busy} onClick={() => void askShop()}>
                  <Icon name="message" size={15} /> {busy ? 'Sending…' : 'Ask the shop'}
                </button>
                <button type="button" className="btn btn--quiet" disabled={busy} onClick={() => setTied(null)}>Keep it here</button>
              </div>
            </div>
          ) : (
          <div className="stack">
            {offers.length > 0 && (
              <p className="offeralert__hint"><Icon name="tag" size={14} /> {offers.join(' and ')} on this order needs it to ship with your other items. Another address is the shop's call.</p>
            )}
            {pending && <p className="offeralert__hint"><Icon name="bell" size={14} /> Waiting for the shop to answer your request for {pending.shipTo.label}.</p>}
            {error && <ErrorNotice message={error} />}
            {book.addresses.map((address) => {
              const on = shipTo ? shipTo.addressId === address.id : address.isDefault;
              return (
                <button key={address.id} type="button" className={`shipchoice${on ? ' is-on' : ''}`} disabled={busy}
                  aria-pressed={on} onClick={() => void choose(address)}>
                  <span className="shipchoice__dot" aria-hidden="true" />
                  <span className="shipchoice__body">
                    <span className="shipchoice__label">{address.label}{address.isDefault && <span className="badge">Default</span>}</span>
                    <AddressText address={address} compact />
                  </span>
                </button>
              );
            })}
            <Link to="/shipping" className="btn btn--quiet">Manage addresses</Link>
          </div>
          )}
        </Modal>
      )}
    </section>
  );
}

/* ── Where orders come from ─────────────────────────────────────────────── */

type PlaceTab = 'states' | 'cities' | 'localities' | 'pincodes';
const PLACE_TABS: { id: PlaceTab; label: string }[] = [
  { id: 'states', label: 'State' }, { id: 'cities', label: 'City' }, { id: 'localities', label: 'Locality' }, { id: 'pincodes', label: 'PIN' },
];

/** Orders by state, city, locality and PIN: a bar per place, busiest first. */
export function PlacesBreakdown({ places, empty }: { places: OrderPlaces; empty: string }) {
  const [tab, setTab] = useState<PlaceTab>('states');
  const rows = places[tab];
  const top = rows[0]?.orders ?? 1;
  return (
    <div className="places">
      <div className="places__tabs" role="tablist" aria-label="Group by">
        {PLACE_TABS.map((entry) => (
          <button key={entry.id} type="button" role="tab" aria-selected={tab === entry.id}
            className={`chip${tab === entry.id ? ' is-on' : ''}`} onClick={() => setTab(entry.id)}>{entry.label}</button>
        ))}
      </div>
      {rows.length === 0 ? <p className="muted places__empty">{empty}</p> : (
        <ol className="places__list">
          {rows.map((row, index) => (
            <li key={row.name} className="places__row" style={{ '--w': `${Math.max(4, (row.orders / top) * 100)}%`, '--i': index } as CSSProperties}>
              <span className="places__rank">{index + 1}</span>
              <span className="places__name">{row.name}</span>
              <span className="places__num"><b>{row.orders}</b> · {Math.round(row.share * 100)}%</span>
              <span className="places__money">{formatMoney(row.revenueMinor)}</span>
              <span className="places__bar" aria-hidden="true" />
            </li>
          ))}
        </ol>
      )}
      <p className="places__note muted">
        {places.withAddress} of {places.total} orders had a delivery address.
      </p>
    </div>
  );
}
