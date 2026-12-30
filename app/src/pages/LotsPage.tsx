import { clip } from '@shared/clip';
import { csvCell } from '../csv';
import { LotCostCard } from '../components/LotCosts';
import { haptic } from '../haptics';
import { reducedMotion } from '../motion';
import { useToast } from '../components/Feedback';
import { confirmSentence } from '../components/Ask';
import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode, type CSSProperties } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { clearLotDraft, readLotDraft, writeLotDraft } from '../lotDraft';
import { BackBar } from '../components/ScrollManager';
import {
  WAITING_FOR_LOT, itemLeaveIndex, lotEndIndex, renderStepText, routeJoinsLot, routeParts, sameSteps,
  type RouteStep, type TrackingRoute, lotNo,
  atSellerYet, laneFlags, lotTag, LOT_NAME_MAX,
} from '@shared/routes';
import { FileIntoLot } from '../components/FileIntoLot';
import { lotIsDone, lotPhase, lotTakesOrders } from '@shared/fulfilment';
import { ClosedLotNotice } from '../components/ClosedLotNotice';
import type { Lot, Order } from '@shared/models';
import { COUNTRY_CHOICES, countryFlag } from '@shared/countries';
import {
  ApiRequestError, api,
  type LotBoard, type LotContents, type LotDetails, type LotRouteView, type LotsResponse,
  type RoutesResponse, type CandidateItem, type LotItem,
} from '../api';
import { LotPhaseBadge, lotLabel } from '../components/LotName';
import { useUndo } from '../components/Undo';
import { UndoStepDialog, pendingOf } from '../components/UndoStepDialog';
import { Ladder } from '../components/Ladder';
import { LotMoveDialog } from '../components/LotMoveDialog';
import { SerialButtons } from '../components/SerialButtons';
import { holdsLotBack, pressTagsOf, pressedWith, serialButtons, withReceivedAs } from '@shared/buttons';
import { isCancelledLike, isStopped } from '@shared/orders';
import { LotPeople } from '../components/LotPeople';
import { PersonTag } from '../components/PersonTag';
import { TAGGED_ROLES, crewButtons, crewSlots, type TaggedRole } from '@shared/services';
import { LotDetailFields, emptyLotDetails, lotDetailsOf } from '../components/LotFields';
import { Avatar, ErrorNotice, Icon, LoadFailed, Modal, type IconName } from '../components/ui';
import { ItemHead } from '../components/ItemHead';
import { InfoTip } from '../components/InfoTip';
import { TrackHero, endedOf, stepEmoji } from '../components/OrderTrack';
import { RouteStudio } from './RouteStudioPage';
import { ForwarderBooking } from '../components/ForwarderBooking';
import { formatDate, formatMoney, formatWeight } from '../format';
import { ConditionTag } from '../components/ConditionTag';
import { PageSkeleton, SkelCards, SkelInline, SkelRows } from '../components/PageSkeletons';
import { Select } from '../components/Select';
import { Spinner } from '../components/Spinner';
import { DaysChip, useShopDays } from '../components/StepDays';
import { daysLeftRange, rangeForStep } from '@shared/step-days';
import { BuyerName, CustomerShop } from '../components/CustomerPopup';
import { askShipment } from '../components/Ask';
import { movieKindFor, playStepMovie } from '../components/StepMovieHost';

/**
 * Who moves this lot, and how to reach them.
 *
 * Three roles and one shape for all of them: a name, optionally an account
 * here behind it, and the details. Tagging somebody is not hiring them - it
 * hands over exactly one screen for exactly this lot, which is how most of
 * this work is actually arranged: a supplier you buy one run from, a friend
 * with a warehouse who breaks up one crate.
 *
 * The name works on its own. A shop already dealing with someone off-platform
 * types it in and the lot behaves identically; the handle is what turns a name
 * into somebody who can see the lot they are working.
 */
function CrewCard({ lot, busy, onRun }: {
  lot: Lot;
  busy: boolean;
  onRun: (label: string, fn: () => Promise<void>) => Promise<void>;
}) {

  const [supplierName, setSupplierName] = useState(lot.supplier?.name ?? '');
  const [supplierHandle, setSupplierHandle] = useState('');
  const [supplierContact, setSupplierContact] = useState(lot.supplier?.contact ?? '');
  const [supplierReference, setSupplierReference] = useState(lot.supplier?.reference ?? '');


  // The handler is tagged the way the supplier is - a name, and their handle
  // here if they have one. There is no list to pick from: whoever a shop names
  // finds the lot under their own My services.
  const [handlerName, setHandlerName] = useState(lot.handler?.name ?? '');
  const [handlerHandle, setHandlerHandle] = useState('');
  const [handlerContact, setHandlerContact] = useState(lot.handler?.contact ?? '');
  const [handlerCity, setHandlerCity] = useState(lot.handler?.city ?? '');

  return (
    <div className="stack">
      <div className="card card--pad stack">
        <div>
          <h2>Supplier</h2>
          <span className="field__hint">
            Who you buy this run from, and who checks and packs it before it leaves. Customers
            never see any of it.
          </span>
        </div>
        <label className="field">
          <span>Name</span>
          <input value={supplierName} onChange={(e) => setSupplierName(e.target.value)}
            placeholder="Guangzhou Toys Ltd" />
        </label>
        <label className="field">
          <span>Their handle here</span>
          <PersonTag value={supplierHandle} onChange={setSupplierHandle}
            placeholder={lot.supplier?.supplierUserId ? 'Tagged. Type another to change it.' : '@their_handle'} />
          <span className="field__hint">
            Optional. Tag them and they get a packing list for this lot — orders, counts and
            weights, never your customers or prices — and tick each one as they pack it.
          </span>
        </label>
        <div className="field-row">
          <label className="field">
            <span>Contact</span>
            <input value={supplierContact} onChange={(e) => setSupplierContact(e.target.value)}
              placeholder="WeChat, phone or email" />
          </label>
          <label className="field">
            <span>Their reference</span>
            <input value={supplierReference} onChange={(e) => setSupplierReference(e.target.value)}
              placeholder="Invoice or order no." />
          </label>
        </div>
        <button type="button" className="btn btn--ghost btn--block" disabled={busy}
          onClick={() => void onRun('Supplier saved.', () =>
            api.updateLotDetails(lot.id, {
              name: lot.name,
              supplierName,
              supplierHandle,
              supplierContact,
              supplierReference,
            }).then(() => setSupplierHandle('')))}>
          Save supplier
        </button>
      </div>

      <ForwarderBooking lot={lot} busy={busy} onRun={onRun} />

      <div className="card card--pad stack">
        <div>
          <h2>Domestic handler</h2>
          <span className="field__hint">
            Who takes delivery when the lot lands and gets the parcels out. They see their own
            screen for this lot and nothing else of yours.
          </span>
        </div>

        <label className="field">
          <span>Name</span>
          <input value={handlerName} onChange={(e) => setHandlerName(e.target.value)}
            placeholder="Bombay Parcel Works" />
        </label>
        <label className="field">
          <span>Their handle here</span>
          <PersonTag value={handlerHandle} onChange={setHandlerHandle}
            placeholder={lot.handler?.handlerUserId ? 'Tagged. Type another to change it.' : '@their_handle'} />
          <span className="field__hint">
            Optional. Tag them and this lot appears in their Domestic handler workspace, with the parcels to
            make up and the buttons your route hands them. A name alone is a note to yourself.
          </span>
        </label>
        <div className="field-row">
          <label className="field">
            <span>Contact</span>
            <input value={handlerContact} onChange={(e) => setHandlerContact(e.target.value)}
              placeholder="Phone or email" />
          </label>
          <label className="field">
            <span>City</span>
            <input value={handlerCity} onChange={(e) => setHandlerCity(e.target.value)}
              placeholder="Mumbai" />
          </label>
        </div>

        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn btn--ghost" style={{ flex: 1 }} disabled={busy}
            onClick={() => void onRun('Handler saved.', () =>
              api.setCrew(lot.id, {
                handlerName,
                handlerHandle: handlerHandle.trim() || undefined,
                handlerContact,
                handlerCity,
              }).then(() => setHandlerHandle('')))}>
            Save handler
          </button>
          {lot.handler && (
            <button type="button" className="btn btn--quiet" disabled={busy}
              onClick={() => void onRun('Handler removed.', () =>
                api.setCrew(lot.id, { handlerUserId: null, handlerName: '', handlerHandle: '' }).then(() => {
                  setHandlerName('');
                  setHandlerHandle('');
                  setHandlerContact('');
                  setHandlerCity('');
                }))}>
              Remove
            </button>
          )}
        </div>
      </div>

      <CrewButtonsCard lot={lot} busy={busy} onRun={onRun} />
    </div>
  );
}

/**
 * What the two tagged people may press and see on this lot.
 *
 * The supplier gets the buttons from before an item joins the lot, the handler
 * the ones from after it leaves - the API holds the same line, so nothing
 * offered here can be refused there. Until the seller picks, each has the
 * stock buttons for their role, which is how every lot worked before.
 */
function CrewButtonsCard({ lot, busy, onRun }: {
  lot: Lot;
  busy: boolean;
  onRun: (label: string, fn: () => Promise<void>) => Promise<void>;
}) {
  const tagged: Record<TaggedRole, boolean> = {
    supplier: Boolean(lot.supplier?.supplierUserId ?? lot.exporterUserId),
    handler: Boolean(lot.handler?.handlerUserId),
  };
  const [seesPayment, setSeesPayment] = useState(Boolean(lot.crew?.handlerSeesPayment));
  /** The keys picked per role, starting from what they have now. */
  // Only what is on their side of the lot: a stock button inside it is not theirs to keep.
  const onSide = (subject: Lot, role: TaggedRole) => {
    const slots = new Set(crewSlots(subject, role).map((slot) => slot.key));
    return crewButtons(subject, role).map((button) => button.key).filter((key) => slots.has(key));
  };
  const [picked, setPicked] = useState<Record<TaggedRole, string[]>>(() => ({
    supplier: onSide(lot, 'supplier'),
    handler: onSide(lot, 'handler'),
  }));
  const draft = lot;
  const keep = (role: TaggedRole) => {
    const slots = new Set(crewSlots(draft, role).map((slot) => slot.key));
    return picked[role].filter((key) => slots.has(key));
  };

  if (!tagged.supplier && !tagged.handler) {
    return (
      <div className="card card--pad stack">
        <h2>What they can press</h2>
        <span className="field__hint">Tag a supplier or a domestic handler by their handle above, then choose the buttons they get on this lot.</span>
      </div>
    );
  }

  return (
    <div className="card card--pad stack">
      <div>
        <h2>What they can press</h2>
        <span className="field__hint">
          The buttons on their screen for this lot. Each press moves the item on its customer’s timeline, so hand over
          only what they will actually do.
        </span>
      </div>

      {TAGGED_ROLES.filter((role) => tagged[role]).map((role) => {
        const slots = crewSlots(draft, role);
        return (
          <fieldset key={role} className="crewbtns__role">
            <legend>{role === 'supplier' ? 'Supplier · before the lot' : 'Domestic handler · after the lot'}</legend>
            {slots.length === 0 ? (
              <span className="faint">
                {role === 'supplier'
                  ? 'This route has no buttons before items join the lot. Add one in the Route Studio.'
                  : 'This route has no buttons after items leave the lot, besides Delivered.'}
              </span>
            ) : slots.map((slot) => {
              const on = picked[role].includes(slot.key);
              return (
                <label key={slot.key} className={`crewbtns__opt${on ? ' is-on' : ''}`}>
                  <input type="checkbox" checked={on}
                    onChange={() => setPicked((current) => ({
                      ...current,
                      [role]: on ? current[role].filter((key) => key !== slot.key) : [...current[role], slot.key],
                    }))} />
                  <span className="crewbtns__label">⚡ {slot.label}</span>
                  {slot.step !== slot.label && <span className="faint">{slot.step}</span>}
                </label>
              );
            })}
          </fieldset>
        );
      })}

      {tagged.handler && (
        <fieldset className="crewbtns__role">
          <legend>Domestic handler · what they see</legend>
          <label className="crewbtns__opt">
            <input type="checkbox" checked={seesPayment} onChange={(event) => setSeesPayment(event.target.checked)} />
            <span className="crewbtns__label">Show them payments</span>
            <span className="faint">What each customer owes and has paid, so they can collect or hold a parcel.</span>
          </label>
          {/* Not a choice: every customer waits on the seller's go-ahead. */}
          <div className="crewbtns__opt is-on crewbtns__fixed">
            <span className="crewbtns__label">✓ You clear each customer: Ready to dispatch</span>
            <span className="faint">
              Always on. You press Ready to dispatch for each customer on the lot’s Orders tab, and
              {' '}{lot.handler?.name || 'the handler'} cannot dispatch their parcel until you have.
            </span>
          </div>
        </fieldset>
      )}

      <button type="button" className="btn btn--ghost btn--block" disabled={busy}
        onClick={() => void onRun('Crew buttons saved.', () =>
          api.setCrew(lot.id, {
            handlerSeesPayment: seesPayment,
            ...(tagged.supplier ? { supplierButtons: keep('supplier') } : {}),
            ...(tagged.handler ? { handlerButtons: keep('handler') } : {}),
          }).then(() => {}))}>
        Save what they can press
      </button>
    </div>
  );
}
/**
 * A route as a lot picker shows it: the steps the lot itself moves through,
 * in the lot's own countries, and how long the whole thing is. Every route
 * starts at Order Placed and ends at Delivered, so those say nothing about
 * which one to pick; the middle is what differs.
 */
function summarise(steps: readonly RouteStep[], vars: { origin?: string | null; destination?: string | null } = {}): string {
  if (steps.length === 0) return 'No steps yet';
  const { before, lot } = routeParts({ steps: [...steps] });
  const middle = steps.slice(before, before + lot).map((step) => renderStepText(step.name, vars));
  const count = `${steps.length} steps`;
  return middle.length > 0 ? `${middle.join(' → ')} · ${count}` : `Never joins a lot · ${count}`;
}

/**
 * The Studio, over whatever screen asked for a route, so writing one never
 * throws away the half-filled form underneath. Saved, it hands the new route
 * straight back to be picked.
 */
export function RouteSheet({ onSaved, onClose }: {
  onSaved: (route: TrackingRoute) => void;
  onClose: () => void;
}) {
  return (
    <Modal title="New route"
      onClose={async () => { if (await confirmSentence('Close the route builder? A route not saved yet is lost.')) onClose(); }}>
      <RouteStudio editing={null} onSaved={onSaved} onCancel={onClose}
        intro={<p className="muted" style={{ marginTop: 0 }}>
          Write it once - it is picked for this lot as soon as it is saved, and any lot after can use it.
        </p>} />
    </Modal>
  );
}

/**
 * Open a lot.
 *
 * Two cards, in the order a shop thinks of a shipment: the lot itself - its
 * name and the lane it ships on - and the people who work it at each part of
 * the journey. Then the route it travels, added from the shop's own routes
 * or written fresh on the Route Studio page. Samples live in the Studio, not here.
 *
 * Writing a route leaves this screen rather than covering it, so everything
 * typed here is kept as a draft and comes back, with the new route already
 * picked, when the Studio sends the seller back.
 *
 * The countries of the shop's last lot are where the next one starts, since
 * most shops run the same lane again; its route is marked in the list.
 */
export function NewLotForm({ onDone, onCancel, bare = false, storeId }: {
  /** Handed the lot just opened, for a caller that has something to put in it. */
  onDone: (lot: Lot) => void;
  onCancel: () => void;
  /** Inside a dialog that already says "New lot": no card, no heading of its own. */
  bare?: boolean;
  /** The shop it is opened in, when it is one they work for: its routes, written by its owner. */
  storeId?: string;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  /* What was typed before leaving for the Studio, read once as the form opens. */
  const [draft] = useState(readLotDraft);
  const [details, setDetails] = useState<LotDetails>(() => ({
    ...emptyLotDetails,
    name: draft?.name ?? '',
    originCountry: draft?.originCountry ?? '',
    destinationCountry: draft?.destinationCountry ?? '',
  }));
  const [forwarderName, setForwarderName] = useState(draft?.forwarderName ?? '');
  const [supplierHandle, setSupplierHandle] = useState(draft?.supplierHandle ?? '');
  const [handlerHandle, setHandlerHandle] = useState(draft?.handlerHandle ?? '');

  /* Picking, never designing: routes are written on the Studio page. */
  const [library, setLibrary] = useState<RoutesResponse | null>(null);
  const [routeId, setRouteId] = useState(draft?.routeId ?? '');
  /** The route the shop's last lot travelled, said beside it so the default is never silent. */
  const [lastRouteId, setLastRouteId] = useState<string | null>(null);
  /** The list of routes, shown once "Add route" is pressed or to change the one picked. */
  const [picking, setPicking] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Read; the draft has done its job once the form is back on screen.
    if (draft) clearLotDraft();
    void Promise.all([api.routes(storeId), api.myLots(storeId).catch(() => null)]).then(([routes, lots]) => {
      setLibrary(routes);
      const last = lots?.lots[0]?.lot;
      const usable = routes.routes.filter(routeJoinsLot);
      const lastRoute = last?.route?.routeId && usable.some((row) => row.id === last.route!.routeId)
        ? last.route.routeId : null;
      setLastRouteId(lastRoute);
      // Only a route the Studio came back with is picked: otherwise the seller
      // adds one, with last lot's marked in the list.
      setRouteId((now) => (now && usable.some((row) => row.id === now) ? now : ''));
      if (last?.originCountry || last?.destinationCountry) {
        setDetails((now) => ({
          ...now,
          originCountry: now.originCountry || last.originCountry || '',
          destinationCountry: now.destinationCountry || last.destinationCountry || '',
        }));
      }
    }).catch(() => setLibrary(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* A route with nothing in its lot lane is for items shipped one by one; a
     lot put on it would have nothing of its own to move. */
  const routes = (library?.routes ?? []).filter(routeJoinsLot);
  const vars = { origin: details.originCountry, destination: details.destinationCountry };
  const picked = routes.find((route) => route.id === routeId) ?? null;

  /** Keep what is typed, and write the route on its own page. */
  function createRoute() {
    writeLotDraft({
      name: details.name,
      originCountry: details.originCountry ?? '',
      destinationCountry: details.destinationCountry ?? '',
      forwarderName,
      supplierHandle,
      handlerHandle,
      routeId,
      returnTo: `${location.pathname}${location.search}`,
    });
    navigate('/routes/studio/new?for=lot');
  }

  function cancel() {
    clearLotDraft();
    onCancel();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!details.name.trim()) {
      setError('Give the lot a name.');
      return;
    }
    if (details.name.trim().length > LOT_NAME_MAX) {
      setError(`Shorten the lot name to ${LOT_NAME_MAX} characters.`);
      return;
    }
    // Said out loud: the country pickers are drawn by the app, so a browser's
    // own "fill this in" bubble has nothing to point at.
    if (!details.originCountry || !details.destinationCountry) {
      setError(`Pick the country it ships ${!details.originCountry ? 'from' : 'to'}.`);
      return;
    }
    if (!routeId) {
      setError('Add the route this lot travels.');
      setPicking(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { lot } = await api.createLot({
        ...details,
        name: details.name.trim(),
        forwarderName: forwarderName.trim() || undefined,
        supplierHandle: supplierHandle.trim() || undefined,
        handlerHandle: handlerHandle.trim() || undefined,
        routeId,
      });
      clearLotDraft();
      onDone(lot);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not create the lot.');
    } finally {
      setBusy(false);
    }
  }

  const pickRow = (id: string, route: { name: string; steps: readonly RouteStep[] }) => (
    <label key={id} className={`pick${routeId === id ? ' is-on' : ''}`}>
      <input type="radio" name="route" checked={routeId === id}
        onChange={() => { setRouteId(id); setPicking(false); setError(null); }} />
      <span className="pick__body">
        <span className="pick__name">
          {route.name}
          {id === lastRouteId && <span className="badge badge--quiet" style={{ marginLeft: 6 }}>Used on your last lot</span>}
        </span>
        <span className="pick__steps">{summarise(route.steps, vars)}</span>
      </span>
    </label>
  );

  return (
    <form className={bare ? 'form' : 'card card--pad form'} onSubmit={submit} noValidate style={bare ? undefined : { marginBottom: 22 }}>
      {!bare && <h2>New lot</h2>}

      {/* The lot itself: what it is called and the lane it ships on. Every
          step its route names - "Received at {origin} warehouse" - reads these. */}
      <section className="rsgroup rsgroup--lot" aria-labelledby="nl-group-lot">
        <h3 id="nl-group-lot" className="rsgroup__title"><span aria-hidden="true">📦</span> Lot</h3>
        <label className="rsfield">
          <span>Lot name *</span>
          {/* No maxLength: it cut a pasted name off without a word. The count says it instead. */}
          <input value={details.name} required placeholder="e.g. Diwali run"
            aria-invalid={details.name.length > LOT_NAME_MAX ? true : undefined}
            onChange={(e) => setDetails({ ...details, name: e.target.value })} />
          <span className={details.name.length > LOT_NAME_MAX ? 'rsgroup__hint rsgroup__hint--bad' : 'rsgroup__hint'}>
            {details.name.length > LOT_NAME_MAX
              ? `${details.name.length - LOT_NAME_MAX} characters too long - up to ${LOT_NAME_MAX}.`
              : `${details.name.length} / ${LOT_NAME_MAX}`}
          </span>
        </label>
        <div className="rsgroup__lane">
          <label className="rsfield">
            <span>From</span>
            <Select value={details.originCountry ?? ''} required aria-label="Ships from"
              onChange={(e) => setDetails({ ...details, originCountry: e.target.value })}>
              <option value="" disabled>Country</option>
              {COUNTRY_CHOICES.map((country) => <option key={country} value={country}>{country}</option>)}
            </Select>
          </label>
          <span className="rsgroup__arrow" aria-hidden="true"><Icon name="right" size={14} /></span>
          <label className="rsfield">
            <span>To</span>
            <Select value={details.destinationCountry ?? ''} required aria-label="Ships to"
              onChange={(e) => setDetails({ ...details, destinationCountry: e.target.value })}>
              <option value="" disabled>Country</option>
              {COUNTRY_CHOICES.map((country) => <option key={country} value={country}>{country}</option>)}
            </Select>
          </label>
        </div>
        <span className="rsgroup__hint">Shown first on every list; the lot number sits beside it.</span>
      </section>

      {/* Who works the lot: one for each part of the journey, in that part's colour. */}
      <section className="rsgroup rsgroup--people" aria-labelledby="nl-group-people">
        <h3 id="nl-group-people" className="rsgroup__title"><span aria-hidden="true">🤝</span> People <span className="rsgroup__opt">optional</span></h3>
        <label className="rsfield rsfield--pre">
          <span><i className="rsgroup__dot" aria-hidden="true" /> Supplier · before the lot</span>
          <PersonTag value={supplierHandle} onChange={setSupplierHandle} placeholder="@their_handle" />
        </label>
        <label className="rsfield rsfield--lot">
          <span><i className="rsgroup__dot" aria-hidden="true" /> Forwarder · in the lot</span>
          <input value={forwarderName} placeholder="Lotus Freight, or your own" aria-label="Forwarder"
            onChange={(e) => setForwarderName(e.target.value)} />
        </label>
        <label className="rsfield rsfield--post">
          <span><i className="rsgroup__dot" aria-hidden="true" /> Domestic handler · after the lot</span>
          <PersonTag value={handlerHandle} onChange={setHandlerHandle}
            placeholder="@their_handle, or empty to dispatch it yourself" />
        </label>
      </section>

      {/* The route: added from the shop's own, or written on the Studio page. */}
      <section className="rsgroup rsgroup--route" aria-labelledby="nl-group-route">
        <h3 id="nl-group-route" className="rsgroup__title"><span aria-hidden="true">🧭</span> Route *</h3>
        <span className="rsgroup__hint">
          Needed to open the lot: the steps it moves through, which buyers follow.
          {library && routes.length === 0 ? ' You have none yet - create one; what you typed here is kept.' : ''}
        </span>

        {!library && <SkelRows n={1} />}

        {library && picked && !picking && (
          <div className="pick is-on" style={{ gridTemplateColumns: 'minmax(0, 1fr) auto', alignItems: 'center' }}>
            <span className="pick__body">
              <span className="pick__name">{picked.name}</span>
              <span className="pick__steps">{summarise(picked.steps, vars)}</span>
            </span>
            <button type="button" className="btn btn--sm btn--quiet" onClick={() => setPicking(true)}>Change</button>
          </div>
        )}

        {library && !picked && !picking && (
          <button type="button" className="btn btn--quiet" style={{ justifySelf: 'start' }} onClick={() => setPicking(true)}>
            <Icon name="plus" size={14} /> Add route
          </button>
        )}

        {library && picking && (
          <>
            {routes.map((route) => pickRow(route.id, route))}
            {storeId
              ? routes.length === 0 && <p className="field__hint">The shop has no route for lots yet. Its owner writes them.</p>
              : (
                <button type="button" className="btn btn--quiet" style={{ justifySelf: 'start' }} onClick={createRoute}>
                  <Icon name="plus" size={14} /> Create a new route
                </button>
              )}
          </>
        )}
      </section>

      {error && <ErrorNotice message={error} />}
      {/* What is still missing, said before Open is pressed rather than one error at a time after. */}
      {!error && (() => {
        const left = [
          !details.name.trim() ? 'a name' : details.name.trim().length > LOT_NAME_MAX ? 'a shorter name' : null,
          !details.originCountry ? 'the country it ships from' : null,
          !details.destinationCountry ? 'the country it ships to' : null,
          !routeId ? 'a route' : null,
        ].filter(Boolean);
        return left.length > 0 ? <p className="faint" role="status" style={{ margin: 0 }}>Still needed: {left.join(', ')}.</p> : null;
      })()}
      <div className="row">
        <button type="submit" className="btn" disabled={busy}>
          {busy ? 'Opening…' : 'Open the lot'}
        </button>
        <button type="button" className="btn btn--quiet" onClick={cancel}>Cancel</button>
      </div>
    </form>
  );
}

/**
 * Correct a lot's details after the fact.
 *
 * Everything set when the lot was opened - including from the popup in the
 * sell flow, where a seller is in a hurry - is editable here, which is what
 * makes it reasonable to ask for only a name up front.
 */
/**
 * Put this lot on a different ladder.
 *
 * A shop picks a route when it opens a lot, which is before it knows whether
 * the forwarder will clear customs or they will. Getting it wrong meant the
 * lot travelled the wrong words to the end, because the route is copied onto
 * the lot and nothing could copy another one over it.
 *
 * Where the lot has got to comes across with it: that is a fact about the
 * shipment rather than about the list describing it.
 */
function ChangeRouteDialog({ lot, storeId, current, onSaved, onCancel }: {
  lot: Lot;
  storeId?: string;
  current: LotRouteView;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [library, setLibrary] = useState<RoutesResponse | null>(null);
  const [routeId, setRouteId] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [designing, setDesigning] = useState(false);

  const load = useCallback(async (pick?: string) => {
    try {
      const result = await api.routes(storeId);
      setLibrary(result);
      setRouteId((existing) => pick ?? existing);
    } catch {
      setLibrary(null);
    }
  }, [storeId]);
  useEffect(() => { void load(); }, [load]);

  /** Only routes a lot can travel: one with nothing in its lot lane has nothing for a lot to move. */
  const routes = (library?.routes ?? []).filter(routeJoinsLot);
  const picked = routes.find((row) => row.id === routeId) ?? null;
  /* The lot's own route is offered again only when it was edited since the
     lot was given it - picking it then is how the lot gets the new steps. */
  const isCurrent = picked !== null && picked.id === current.routeId;
  const currentBehind = routes.some((row) => row.id === current.routeId && !sameSteps(row.steps, current.steps));
  const unchanged = isCurrent && !currentBehind;
  const vars = { origin: lot.originCountry, destination: lot.destinationCountry };
  const filling = current.currentStep < current.offset;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.setLotRoute(lot.id, routeId || null, note.trim() || undefined);
      onSaved();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not change the route.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
    <Modal title="Change route" onClose={onCancel}>
      <form className="form" onSubmit={submit}>
        <p className="muted" style={{ marginTop: 0 }}>
          Travelling <strong>{current.name}</strong>,{' '}
          {filling
            ? 'still filling - it has not taken any of its own steps yet.'
            : <>at step {current.currentStep + 1} of {current.steps.length}.</>}{' '}
          Everyone in this lot reads the new steps from the equivalent point, not from the beginning.
        </p>

        {library && routes.length > 0 ? (
          <label className="field">
            <span>Route</span>
            <Select value={routeId} onChange={(event) => setRouteId(event.target.value)}>
              <option value="" disabled>Pick a route</option>
              {routes.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                  {row.id === current.routeId
                    ? (currentBehind ? ' — this lot\'s route, edited since: update it' : ' — this lot\'s route now')
                    : ''}
                </option>
              ))}
            </Select>
          </label>
        ) : (
          <p className="field__hint">
            {library ? (storeId ? 'The shop has no route for lots yet. Its owner writes them.' : 'You have no route for lots yet.') : <SkelInline w={170} />}
          </p>
        )}

        {!storeId && (
          <button type="button" className="silkcta silkcta--sm" style={{ justifySelf: 'start' }}
            onClick={() => setDesigning(true)}>
            <span className="silkcta__label">+ Write your own route</span>
          </button>
        )}

        {picked && <p className="field__hint" style={{ margin: 0 }}>{summarise(picked.steps, vars)}</p>}
        {picked && <Ladder steps={picked.steps} current={-1} vars={vars} locks />}

        {picked && !unchanged && (
          <label className="field">
            <span>Note (optional)</span>
            <textarea value={note} rows={2} onChange={(event) => setNote(event.target.value)}
              placeholder="Forwarder is handling customs now, so the steps changed." />
            <span className="field__hint">
              Every customer in this lot reads it, beside the change.
            </span>
          </label>
        )}
        {unchanged && <p className="field__hint">This lot already travels these exact steps.</p>}

        {error && <ErrorNotice message={error} />}
        <div className="row">
          <button type="submit" className="btn" disabled={busy || !picked || unchanged}>
            {busy ? 'Changing…' : isCurrent ? 'Update to the new steps' : 'Change the route'}
          </button>
          <button type="button" className="btn btn--quiet" onClick={onCancel}>Cancel</button>
        </div>
      </form>
    </Modal>
    {designing && (
      <RouteSheet onClose={() => setDesigning(false)}
        onSaved={(route) => { setDesigning(false); void load(routeJoinsLot(route) ? route.id : undefined); }} />
    )}
    </>
  );
}

function EditLotDialog({ lot, onSaved, onCancel }: {
  lot: Lot;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [details, setDetails] = useState<LotDetails>(() => lotDetailsOf(lot));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.updateLotDetails(lot.id, { ...details, name: details.name.trim() });
      onSaved();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save these details.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Lot details" onClose={onCancel}>
      <form className="form" onSubmit={submit}>
        <LotDetailFields value={details} onChange={setDetails} />
        {error && <ErrorNotice message={error} />}
        <div className="row">
          <button type="submit" className="btn" disabled={busy || !details.name.trim()}>
            {busy ? 'Saving…' : 'Save details'}
          </button>
          <button type="button" className="btn btn--quiet" onClick={onCancel}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * One item in a lot, and the buyer waiting for it.
 *
 * Once the lot is with the seller it stops being one object: the crate is
 * open, thirty-four parcels are on the floor, and each one is finished on its
 * own. Before that the ticks would be a lie - nothing can be packed while it is
 * over the Bay of Bengal - so they are not offered.
 */
function LotItemRow({ item, lotId, lotStep, vars, steps, others, busy, box, onTick, onLot, onMove, onNote, onRelot }: {
  item: LotItem;
  /** The customer's other orders a press on this one moves too: those boxed, or pressed, with it. */
  box?: (key: string, on: boolean) => LotItem[];
  lotId: string;
  /** The lot's route, which is the ladder this item rides. */
  steps: RouteStep[];
  /** The shop's other open lots, for an item that has to ride a different one. */
  others: { id: string; name: string; lotNumber?: string | null }[];
  busy: boolean;
  /** Where the lot is on its route. */
  lotStep: number;
  vars: { origin?: string | null; destination?: string | null };
  /** A press of the item's own, already confirmed. */
  onTick: (key: string, on: boolean) => void;
  /** The Lot stop on the item's line: up to where the lot itself is moved. */
  onLot: () => void;
  onMove: (to: number, details?: { trackingId?: string; shipper?: string }) => void | Promise<void>;
  onNote: (note: string, at: number) => void | Promise<void>;
  onRelot: (lotId: string) => void | Promise<void>;
}) {
  const gone = Boolean(item.checkpoints.dispatched) || Boolean(item.checkpoints.delivered);
  /* Called off: its journey ended where it was, so there is nothing to press. */
  const ended = endedOf({ status: item.status as Order['status'], updatedAt: item.history.at(-1)?.enteredAt ?? '' });
  /* Past the crate's last rung the item is worked on its own: from its
     order, with the same dispatch card an in-hand sale uses. */
  const leaveAt = itemLeaveIndex({ steps });
  const onItsOwn = item.currentStep + 1 >= leaveAt;
  const toItem = (
    <Link className="ladder__leave-go" to={`/order/${item.id}`} state={{ from: `/shop?tab=lots&lot=${encodeURIComponent(lotId)}` }}>
      Dispatch &amp; track this order <Icon name="right" size={11} />
    </Link>
  );
  /** Folded away by default: thirty-four open ladders is not a manifest. */
  const [open, setOpen] = useState(false);

  return (
    <article className={`ocard ocard--${ended ? 'quiet' : gone ? 'ok' : 'accent'} lotitem${gone || ended ? ' lotitem--gone' : ''}`}>
      <ItemHead id={item.id} name={item.itemName} to={`/order/${item.id}`}
        state={{ from: `/shop?tab=lots&lot=${encodeURIComponent(lotId)}` }}
        badges={item.ownStep && !ended && <span className="badge badge--warn">Own timeline</span>}
        meta={<>
          <ConditionTag condition={item.condition} />
          {item.quantity > 1 && <><span aria-hidden="true">·</span><span>×{item.quantity}</span></>}
        </>}
        side={ended
          ? <span className="badge badge--accent">🚫 {ended.label}</span>
          : gone && <span className="badge badge--ok">{item.checkpoints.delivered ? 'Delivered' : 'Dispatched'}</span>} />

      {!ended && onItsOwn && (
        <div className="lotitem__own">
          <span className="faint">Out of the lot — tracked on its own now.</span>
          {toItem}
        </div>
      )}

      {/* The buttons that move this item's tracking - its own presses and
          the lot's moves, one after another, exactly as its order card has
          them. Every one asks first. */}
      {!ended && <SerialButtons
        buttons={serialButtons(withReceivedAs(steps, item.receivedAs), lotStep, item.ticks, vars)}
        busy={busy}
        who={{ itemName: item.itemName, buyerName: item.buyerName }}
        onItem={(key, on) => onTick(key, on)}
        alertFor={(button) => {
          const mates = box?.(button.key, true) ?? [];
          return mates.length > 0 ? (
            <div className="notice" role="note" style={{ margin: 0 }}>
              <b>📦 Packed in one box with {mates.length === 1 ? 'another order' : `${mates.length} other orders`}, so all {mates.length + 1} move on together:</b>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                {[item, ...mates].map((one) => <li key={one.id}>{one.itemName}</li>)}
              </ul>
            </div>
          ) : null;
        }}
        more={(button) => { const n = box?.(button.key, true).length ?? 0; return n > 0 ? `box of ${n + 1}` : null; }}
        together={(key) => {
          const group = box?.(key, false) ?? [];
          return group.length > 0 ? { names: [item.itemName, ...group.map((one) => one.itemName)], unpacks: false } : null;
        }}
        onLot={onLot}
        orderLink={{ to: `/order/${item.id}`, state: { from: `/shop?tab=lots&lot=${encodeURIComponent(lotId)}` } }}
        stepOf={{ at: item.currentStep, of: steps.length }}
      />}

      {/* One item's own timeline. Almost always the lot's, which is why it is
          closed: it is opened for the exception - the piece pulled at customs
          while the rest of the crate cleared - and that exception is exactly
          what nobody could tell its buyer before. */}
      {!ended && <button type="button" className="lotitem__more" aria-expanded={open}
        onClick={() => setOpen(!open)}>
        <Icon name={open ? 'down' : 'right'} size={12} />
        {open ? 'Hide' : 'Note, or move this order alone'}
      </button>}

      {open && !ended && (
        <>
          <Ladder
            steps={steps}
            current={item.currentStep}
            history={item.history}
            waitingFor={item.waitingForLot ? WAITING_FOR_LOT : null}
            leaveAt={leaveAt}
            leaveNote={toItem}
            busy={busy}
            whose={`Only ${item.buyerName} reads this one.`}
            onMove={onMove}
            onNote={onNote}
          />

          {/* A piece that missed the cut-off rides the next run. It goes on the
              item rather than on the lot because that is the decision: this
              one, not this crate. */}
          {others.length > 0 && item.status !== 'delivered' && (
            <label className="field field--inline">
              <span>Move to another lot</span>
              <Select value="" disabled={busy}
                onChange={(event) => event.target.value && onRelot(event.target.value)}>
                <option value="">Stays in this lot</option>
                {others.map((lot) => (
                  <option key={lot.id} value={lot.id}>
                    {lotLabel(lot)}
                  </option>
                ))}
              </Select>
              <span className="field__hint">
                It starts this lot's route where the lot is, and {item.buyerName} is told.
              </span>
            </label>
          )}
        </>
      )}
    </article>
  );
}

/** A lot's items under the customer who bought them, in the order each first appears. */
function itemsByCustomer(items: readonly LotItem[]) {
  const groups = new Map<string, { key: string; name: string; handle: string | null; rows: LotItem[] }>();
  for (const item of items) {
    const group = groups.get(item.buyerId);
    if (group) group.rows.push(item);
    else groups.set(item.buyerId, { key: item.buyerId, name: item.buyerName, handle: item.buyerHandle, rows: [item] });
  }
  return [...groups.values()];
}

/**
 * What can go in this lot.
 *
 * Everything the shop has sold that is bound for a lot and is not in one -
 * which, before this screen existed, was a list nobody could see. An item sold
 * three weeks before the run was opened simply sat there, and the buyer was
 * shown a domestic timeline for something that had not been bought yet.
 */
function AddItemsPanel({ lotId, closed = false, moved = false, onClose, onAdded, onReopened }: {
  lotId: string;
  /** Shut to new orders: nothing goes in until it is reopened. */
  closed?: boolean;
  /** Taken a step of its own, so it cannot be reopened. */
  moved?: boolean;
  onClose: () => void;
  onAdded: () => void;
  onReopened?: (quiet: boolean) => void;
}) {
  const [items, setItems] = useState<CandidateItem[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void api
        .lotCandidates(lotId, query || undefined)
        .then((result) => !cancelled && setItems(result.items))
        .catch((err: unknown) => {
          if (!cancelled) {
            setError(err instanceof ApiRequestError ? err.message : 'Could not load your items.');
          }
        });
    }, 160);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [lotId, query]);

  async function add() {
    setBusy(true);
    setError(null);
    try {
      await api.addItemsToLot(lotId, picked);
      onAdded();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not add those.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="picker-panel stack">
      <div className="row row--between">
        <strong>Add orders</strong>
        <button type="button" className="btn btn--quiet btn--sm" onClick={onClose}>Close</button>
      </div>

      {closed ? (
        <ClosedLotNotice lotId={lotId} moved={moved} onReopened={(_lot, quiet) => onReopened?.(quiet)} />
      ) : (<>

      <div className="search">
        <span className="search__icon"><Icon name="search" /></span>
        <input value={query} onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by item or customer…" aria-label="Search orders" />
      </div>

      {error && <ErrorNotice message={error} />}

      {items === null ? (
        <SkelRows n={4} />
      ) : items.length === 0 ? (
        <p className="muted">
          {query
            ? 'Nothing matches that.'
            : 'Nothing waiting. Orders appear here when somebody buys an import that has no lot yet.'}
        </p>
      ) : (
        items.map((item) => {
          const on = picked.includes(item.id);
          return (
            <label key={item.id} className="tick">
              <input type="checkbox" checked={on}
                onChange={() =>
                  setPicked(on ? picked.filter((id) => id !== item.id) : [...picked, item.id])} />
              <span>
                {item.itemName}
                <span className="faint"> — {item.buyerName}{item.quantity > 1 ? ` ×${item.quantity}` : ''}</span>
              </span>
            </label>
          );
        })
      )}

      <button type="button" className="btn" disabled={busy || picked.length === 0} onClick={() => void add()}>
        {busy ? 'Adding…' : `Add selected${picked.length > 0 ? ` (${picked.length})` : ''}`}
      </button>
      </>)}
    </div>
  );
}

/** One lot: what's in it, how to move it, and where the tracking goes. */
/** Which face of a lot you are looking at. */
type LotSection = 'people' | 'tracking' | 'crew' | 'costs' | 'settings';

const LOT_SECTIONS: { id: LotSection; label: string; icon: IconName; hint: string }[] = [
  { id: 'people', label: 'Orders', icon: 'users', hint: 'Customers & Orders: every order, customer by customer, and what each still owes' },
  { id: 'tracking', label: 'Tracking', icon: 'truck', hint: 'Where the whole lot is, and every item in it' },
  { id: 'crew', label: 'Crew', icon: 'plane', hint: 'Who moves it' },
  { id: 'costs', label: 'Costs', icon: 'bank', hint: 'Freight, duty and fees, split into landed cost and margin per item' },
  { id: 'settings', label: 'Settings', icon: 'settings', hint: 'Its name and its route' },
];

/*
 * What an order that holds a lot back is still missing, said in plain words
 * a seller reads at a glance: "not in the 🇨🇳 China warehouse yet". One
 * sentence per checkpoint, the country filled in from the lot; a button of
 * the seller's own falls back to its step's name.
 */
type Lane = { origin?: string | null; destination?: string | null };
function placeName(country: string | null | undefined, fallback: string) {
  const name = country?.trim();
  return name ? renderStepText('{origin}', { origin: name }) : fallback;
}
function notYet(key: string, step: string, lane: Lane): { short: string; fix: string | null } {
  const origin = `the ${placeName(lane.origin, 'origin')} warehouse`;
  const dest = `the ${placeName(lane.destination, 'destination')} warehouse`;
  switch (key) {
    case 'china_received': return { short: `not in ${origin} yet`, fix: 'received' };
    case 'china_packed': return { short: `not packed at ${origin} yet`, fix: 'packed' };
    case 'india_received': return { short: `not in ${dest} yet`, fix: 'received' };
    case 'ready_to_dispatch': return { short: 'not ready to send yet', fix: 'ready' };
    case 'packed': return { short: 'not packed yet', fix: 'packed' };
    case 'dispatched': return { short: 'not sent out yet', fix: 'sent' };
    case 'delivered': return { short: 'not delivered yet', fix: 'delivered' };
    default: return { short: `not at “${step}” yet`, fix: null };
  }
}

/**
 * One lot, in five faces.
 *
 * It used to be one scroll with everything on it - the manifest, the ladder,
 * the forwarder, the crew, the listings - which is four jobs stacked into a
 * page nobody could find anything on. They are four questions with four
 * answers, and a lot is worked one question at a time.
 */
export function LotDetail({ lotId, storeId, onBack, customers }: {
  lotId: string;
  /** The shop it belongs to, when it is one they work for rather than their own. */
  storeId?: string;
  onBack: () => void;
  /**
   * The Customers & Orders section: the shop's own order cards, scoped to this
   * lot and grouped by customer. Handed in by the Sell tab, which owns those
   * cards, so the two screens draw one card and not two. Without it the
   * section falls back to the packing board.
   */
  customers?: (ctx: { onChanged: () => void; onTracking: () => void; onCrew: () => void }) => ReactNode;
}) {
  const [data, setData] = useState<LotContents | null>(null);
  const offerUndo = useUndo();
  const [siblings, setSiblings] = useState<LotsResponse['lots']>([]);
  const [error, setError] = useState<string | null>(null);
  /*
   * A move the lot cannot make yet: some orders in it have not had their own
   * buttons pressed up to the step it would move to. The lot carries them
   * all together, so it waits - and the seller is told which ones, and what
   * each still needs, rather than a buyer reading a step their piece never
   * reached.
   */
  const [gate, setGate] = useState<{
    targetAbsolute: number;
    details?: { trackingId?: string; shipper?: string };
    label: string;
    missing: { item: LotItem; needs: { key: string; label: string; step: string } }[];
  } | null>(null);
  const [confirmingBypass, setConfirmingBypass] = useState(false);
  /** Asking before a closed lot opens again: its customers are told. */
  const [reopening, setReopening] = useState(false);
  /* Every move made from Tracking asks first - the lot's and one item's
     alike - because each one changes what a buyer reads. The gate above is a
     second question, asked only where items would pass the warehouse unticked. */
  const [asking, setAsking] = useState<{ title: string; text: ReactNode; yes: string; go: () => void } | null>(null);
  /**
   * The latest step being taken back, the lot's or one item's: asked first,
   * saying whether anyone will be told. `recheck` reads whether it is still
   * inside its three minutes when the answer comes, not when it was asked.
   */
  const [undoAsk, setUndoAsk] = useState<{
    name: string; who: string; pending: boolean;
    recheck: () => { id: string } | null;
    go: (pending: { id: string } | null) => void;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  /* Whether it worked is decided where it happened, not guessed from the
     wording afterwards - which is what a growing regular expression over
     every success message had become. */
  const [flash, setFlash] = useState<{ text: string; ok: boolean } | null>(null);
  /* Customers & Orders first: it's where every item's own tracking - and
     the one tick that ends it, "Delivered" - actually happens. */
  /* `view=tracking` opens straight onto Tracking: the Lot button on an order card lands here. */
  const [params, setParams] = useSearchParams();
  const [section, setSection] = useState<LotSection>(params.get('view') === 'tracking' ? 'tracking' : 'people');
  /*
   * `focus=move`: sent here by a Move lot button - on an order card, or on an
   * order's timeline. Tracking opens on the very rung the lot moves to next,
   * not at the top of the page, so the press that brought the seller here is
   * finished by one more press where they land.
   */
  const [focusing, setFocusing] = useState(() => params.get('focus') === 'move');
  /** The lot being moved on to its next step, in the shared Move popup. */
  const [moving, setMoving] = useState(false);
  const toast = useToast();
  /* Good news is a toast, not a green block pushing the page down; only a
     problem stays on the page, beside what it is about. */
  useEffect(() => {
    if (!flash?.ok) return;
    toast(flash.text, 'ok');
    setFlash(null);
  }, [flash, toast]);
  /** Reopening runs several requests; the button says so until they are done. */
  const [reopenBusy, setReopenBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [rerouting, setRerouting] = useState(false);
  const [adding, setAdding] = useState(false);
  /* The customer board, fetched the first time somebody asks for it: a seller
     opening a lot to move it on should not pay for a manifest of names. */
  const [people, setPeople] = useState<LotBoard | null>(null);
  /** Bumped when items join from below, so the order cards above read the lot again. */
  const [joined, setJoined] = useState(0);

  /*
   * The lot itself, and - only when asked - the shop's other lots and loose
   * listings beside it. Those two only change when something joins or leaves
   * this lot, so a tick or a step reads back just this lot rather than every
   * lot the shop has.
   */
  const load = useCallback(async (withLots = true) => {
    try {
      const [contents, lots] = await Promise.all([
        api.lotContents(lotId),
        withLots ? api.myLots(storeId) : Promise.resolve(null),
      ]);
      setData(contents);
      if (lots) {
        setSiblings(lots.lots);
      }
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load this lot.');
    }
  }, [lotId, storeId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (section !== 'people' || people || customers) return;
    void api.lotBoard(lotId, storeId)
      .then(setPeople)
      .catch((err: unknown) =>
        setError(err instanceof ApiRequestError ? err.message : 'Could not load who is in this lot.'));
  }, [section, people, lotId, storeId, customers]);

  /* Landed from a Move lot button: scroll to the rung it moves to, and if the
     lot is still taking orders, say that it has to be closed first. */
  const filling = data ? lotTakesOrders(lotPhase(data.lot)) : false;
  const focusTimers = useRef<number[]>([]);
  useEffect(() => () => { focusTimers.current.forEach(window.clearTimeout); }, []);
  useEffect(() => {
    if (!focusing || !data || section !== 'tracking') return undefined;
    setFocusing(false);
    if (params.get('focus')) {
      setParams((current) => {
        const copy = new URLSearchParams(current);
        copy.delete('focus');
        return copy;
      }, { replace: true });
    }
    /* Once now, and once more after what loads above it (the shop's header,
       its coach) has had time to push it down. Not cancelled when this effect
       re-runs for `focusing` going false - only when the lot is closed. */
    const find = () => {
      const box = document.getElementById('lot-tracking');
      // The rung with its Move here button, else the one the lot is on.
      return box?.querySelector('.ladder__move')?.closest('li') ?? box?.querySelector('li.is-current') ?? box;
    };
    focusTimers.current.push(window.setTimeout(() => {
      const rung = find();
      if (!rung) return;
      rung.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
      spotlight(rung);
    }, 160), window.setTimeout(() => {
      const rung = find();
      if (!rung) return;
      const box = rung.getBoundingClientRect();
      const middle = box.top + box.height / 2;
      if (Math.abs(middle - window.innerHeight / 2) > window.innerHeight / 3) {
        rung.scrollIntoView({ behavior: 'auto', block: 'center' });
      }
    }, 1100));
    if (filling) askToClose();
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusing, data, section]);

  /** Bring the seller to Tracking, on the rung the lot moves to next. */
  function goMove() {
    setSection('tracking');
    requestMove(nextAt, undefined, '');
  }

  /** A lot moves only once it is closed: say so, and take them to the button that does it. */
  function askToClose() {
    haptic('tap');
    toast('Close the lot before moving it - no more orders can join once it is closed.', 'info', {
      label: 'Go to Close lot',
      onClick: () => {
        const button = document.getElementById('lot-close');
        if (!button) return;
        button.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
        spotlight(button);
        (button as HTMLButtonElement).focus({ preventScroll: true });
      },
    });
  }

  // A <div>, not a <main>: this is drawn inside the Sell tab's own <main>.
  /* How long each step usually takes - measured, never typed: the late flag and the time to go. */
  const shopDays = useShopDays(data?.lot.sellerId ?? null);
  if (error && !data) return <div className="stack"><ErrorNotice message={error} /></div>;
  if (!data) return <PageSkeleton shape="lotDetail" />;

  const { lot, listings, totals, route, items } = data;
  /** Somewhere else an item could ride: any open lot of this shop but this one. */
  const others = siblings
    .map((entry) => entry.lot)
    .filter((entry) => entry.id !== lot.id && !lotIsDone(entry));

  /*
   * The lot's own ladder: the half of the route that happens to the whole
   * consignment. The other half happens to one item at a time, before it is
   * in here. `lotStep` is -1 while the lot is open and filling.
   */
  const lotSteps = route.steps.slice(route.offset);
  const lotStep = route.currentStep - route.offset;
  // The crate stops where it is unpacked; after that each item goes out and is
  // delivered on its own (the Items list below), and the lot closes itself.
  const crateEnd = lotEndIndex(route);
  const unpacked = route.currentStep >= crateEnd;
  /* The next step the crate can move to - never one in the half before it, so
     a lot that is still sitting further back than "filling" moves onto its own
     first step rather than offering nothing. */
  const nextAt = Math.max(route.currentStep + 1, route.offset);
  const nextStep = nextAt <= crateEnd ? route.steps[nextAt] ?? null : null;
  const lane = { origin: lot.originCountry, destination: lot.destinationCountry };
  /* How long the lot has sat on its step, against how long the seller said
     that step usually takes: the late flag, and roughly how long is left. */
  const onStepSince = [...data.history].reverse().find((event) => event.movedLot)?.enteredAt ?? null;
  const daysOnStep = onStepSince ? Math.max(0, Math.floor((Date.now() - Date.parse(onStepSince)) / 86_400_000)) : null;
  const usualDays = lotStep >= 0 ? rangeForStep(shopDays?.steps, route.steps[route.currentStep]?.name ?? '') : null;
  // Late only past the top of the usual range: the bottom of it is not a promise.
  const late = !lotIsDone(lot) && usualDays !== null && daysOnStep !== null && daysOnStep > usualDays.high;
  const daysLeft = lotStep >= 0 && !lotIsDone(lot) ? daysLeftRange(route.steps, route.currentStep, shopDays?.steps, daysOnStep ?? 0) : null;
  /* Who to ring about the step the lot is on: the forwarder while it is in
     their hands (a step handed to them, or any step before it lands), the
     handler once it is with them at the destination. */
  const hereStep = lotStep >= 0 ? route.steps[route.currentStep] : undefined;
  const landed = hereStep ? atSellerYet({ route: { routeId: route.routeId, name: route.name, steps: route.steps }, currentStep: route.currentStep, stage: lot.stage }) : false;
  const contactNow = !hereStep || lotIsDone(lot) ? null
    : hereStep.assignee === 'forwarder' || !landed
      ? (lot.forwarder?.name ? { role: 'Forwarder', name: lot.forwarder.name, contact: lot.forwarder.contact ?? null } : null)
      : (lot.handler?.name ? { role: 'Handler', name: lot.handler.name, contact: lot.handler.contact } : null);
  /** The orders the lot would leave behind by moving to `target`, and the button each still needs. */
  const holdingAt = (target: number) => (target > route.currentStep
    ? items
      .filter((item) => !isStopped(item.status as Parameters<typeof isStopped>[0]) && item.status !== 'delivered')
      .flatMap((item) => {
        const needs = holdsLotBack(withReceivedAs(route.steps, item.receivedAs), target, item.ticks, lane);
        return needs ? [{ item, needs }] : [];
      })
    : []);
  const holding = nextStep ? holdingAt(nextAt) : [];
  const done = lotIsDone(lot) || lotStep >= lotSteps.length - 1;
  const phase = lotPhase(lot);
  /* Before its first step a lot is Filling, or Closed once the seller shuts it;
     after that, the step it is on - and the phase badge follows on its own. */
  const status = lotIsDone(lot) ? 'Delivered'
    : lotStep < 0 ? (phase === 'closed' ? 'Closed' : phase === 'reopened' ? 'Reopened' : 'Filling')
      : renderStepText(lotSteps[lotStep]?.name ?? 'Filling', lane);
  /* The step said short for the badge: "Dispatched 🇩🇪" for "Dispatched from
     the 🇩🇪 Germany warehouse". The full wording is on the Tracking ladder. */
  const statusShort = shortStatus(status);
  /** One colour per state: amber while filling, blue on the move, green once delivered. */
  const tone = done ? 'done' : lotStep < 0 ? 'filling' : 'moving';

  /** `membership` for anything that moves an item or listing in or out of this lot. */
  async function run(label: string, fn: () => Promise<void>, membership = false) {
    setBusy(true);
    setFlash(null);
    try {
      await fn();
      await load(membership);
      // The board is a second read of the same lot, so a tick that changes one
      // must not leave the other showing what it used to say.
      setPeople(null);
      // A move says itself on the badge and the undo bar; no label, no flash.
      if (label) setFlash({ text: label, ok: true });
    } catch (err) {
      /* Refused because items changed since this page loaded: every one of
         them is named, not only the first, and the board is read again so
         the checklist below shows the same list. */
      const held = err instanceof ApiRequestError && err.code === 'orders_not_ready' && Array.isArray(err.detail?.held)
        ? (err.detail!.held as { itemName: string; buyerName: string; label: string }[])
        : null;
      if (held) void load();
      setFlash({
        text: held && held.length > 1
          ? `${held.length} items still need a button before the lot can move: ${held
            .map((row) => `${row.itemName} (${row.buyerName}) - “${row.label}”`).join('; ')}.`
          : err instanceof Error ? err.message : 'Something went wrong.',
        ok: false,
      });
    } finally {
      setBusy(false);
    }
  }

  /*
   * Every lot move goes through here, whether it came from the "Move to
   * next" button or from dragging a rung on the ladder - one gate, not two,
   * so there is exactly one place that can let a lot travel past items that
   * never checked in.
   *
   * The gate only exists where the route actually has a step for it: a
   * route with no international-warehouse trigger (a courier run, say) has
   * nothing to check and moves exactly as it always did.
   */
  function requestMove(
    targetAbsolute: number,
    details: { trackingId?: string; shipper?: string } | undefined,
    label: string,
    confirmed = false,
  ) {
    /* Back a step: the undo of the latest move, asked first. Inside its three
       minutes it comes off with no trace; after them it is a move of its own. */
    if (targetAbsolute < route.currentStep && !confirmed) {
      const latest = () => pendingOf([...(data?.history ?? [])].reverse().find((event) => event.movedLot));
      const customers = new Set(items.map((item) => item.buyerName)).size;
      setUndoAsk({
        name: renderStepText(route.steps[route.currentStep]?.name ?? 'This step', lane),
        who: customers === 0 ? 'nobody' : customers === 1 ? 'the customer in this lot' : `each of the ${customers} customers in this lot`,
        pending: Boolean(latest()),
        recheck: latest,
        go: (pending) => void run(pending ? 'Move undone. Nobody was told.' : label, () => (pending
          ? api.stepLot(lot.id, { to: targetAbsolute, undoOf: pending.id }).then(() => {})
          : api.stepLot(lot.id, { to: targetAbsolute, ...details }).then((result) => offerLotUndo(result, true)))),
      });
      return;
    }
    // Only a closed lot sets off: until then orders can still join it.
    if (lotTakesOrders(phase) && targetAbsolute > route.currentStep) {
      askToClose();
      return;
    }
    if (targetAbsolute > crateEnd) {
      setFlash({
        text: 'This lot is unpacked. Mark each item dispatched and delivered on its own; the lot closes when the last one arrives.',
        ok: false,
      });
      return;
    }
    // Asked before anything else: which orders are holding it back, not "are you sure" and then no.
    const missing = holdingAt(targetAbsolute);
    if (missing.length > 0) {
      setGate({ targetAbsolute, details, label, missing });
      return;
    }
    /* On to the next step: one popup, the same one every Move lot button
       opens - a note, and the courier and tracking ID on a hand-over. */
    if (!confirmed && !details && targetAbsolute === nextAt) {
      setMoving(true);
      return;
    }
    if (!confirmed && targetAbsolute <= crateEnd) {
      const name = renderStepText(route.steps[targetAbsolute]?.name ?? 'that step', lane);
      setAsking({
        title: 'Move the whole lot?',
        text: <><strong>{lotTag(lot.name)}</strong> moves to <strong>{name}</strong>. Every item in it moves with it, and
          every customer in it reads the new step.</>,
        yes: `🚢 Move lot to ${name}`,
        go: () => requestMove(targetAbsolute, details, label, true),
      });
      return;
    }
    void run(label, () => api.stepLot(lot.id, { to: targetAbsolute, ...details }).then((result) => {
      const step = route.steps[targetAbsolute];
      if (step) {
        const said = renderStepText(step.name, { origin: lot.originCountry, destination: lot.destinationCountry });
        playStepMovie({ kind: movieKindFor(step.trigger ?? null, said), title: said, sub: `${lotTag(lot.name)} · every order in it moved` });
      }
      offerLotUndo(result);
    }));
  }

  /** After a move of the whole lot: three minutes to take it back. */
  function offerLotUndo(result: { undo?: { id: string; until: string; to: number } }, back = false) {
    // Felt as well as seen: the whole crate just moved.
    haptic();
    const undo = result.undo;
    if (!undo) return;
    /* A step taken back: undoing it puts the step back. */
    offerUndo({
      label: back ? `${lotTag(lot.name)} moved back` : `${lotTag(lot.name)} moved`,
      until: undo.until,
      undo: async () => { await api.stepLot(lot.id, { to: undo.to, undoOf: undo.id }); },
      onUndone: () => {
        setFlash({ text: back ? 'Step put back. Nobody was told.' : 'Move undone. Nobody was told.', ok: true });
        void load();
      },
      redo: back,
      onSettled: () => void load(),
    });
  }

  /** After closing the lot: three minutes to open it again, as if it never shut. */
  function offerCloseUndo(result: { undo?: { id: string; until: string } }) {
    haptic();
    const undo = result.undo;
    if (!undo) return;
    offerUndo({
      label: `${lotTag(lot.name)} closed`,
      until: undo.until,
      undo: async () => { await api.closeLot(lot.id, false, undo.id); },
      onUndone: () => { setFlash({ text: 'Close undone. The lot is taking orders again, and nobody was told.', ok: true }); void load(); },
    });
  }

  /**
   * Open a closed lot again. One that has already moved goes back to where it
   * sat closed first - a box on its way cannot take another piece - and then
   * opens. Either way, one undo bar takes all of it back for three minutes;
   * until then its customers are not told.
   */
  async function reopenLot() {
    const floor = route.offset - 1;
    let back: { to: number; id: string } | undefined;
    let movedTo: number | undefined;
    let result: Awaited<ReturnType<typeof api.closeLot>> | undefined;
    setReopenBusy(true);
    await run('', async () => {
      if (route.currentStep > floor) {
        movedTo = route.currentStep;
        /* The latest move still inside its three minutes comes off with no trace. */
        const latest = pendingOf([...(data?.history ?? [])].reverse().find((event) => event.movedLot));
        let at = route.currentStep;
        if (latest) at = (await api.stepLot(lot.id, { to: floor, undoOf: latest.id })).lot.currentStep ?? floor;
        if (at > floor) back = (await api.stepLot(lot.id, { to: floor })).undo;
      }
      result = await api.closeLot(lot.id, false);
    }).finally(() => setReopenBusy(false));
    if (!result) return;
    haptic();
    const undo = result.undo;
    const until = undo?.until ?? new Date(Date.now() + 3 * 60 * 1000).toISOString();
    offerUndo({
      label: `${lotTag(lot.name)} reopened`,
      until,
      undo: async () => {
        // Shut again, then put back the steps it gave up to open.
        await api.closeLot(lot.id, true, undo?.id);
        if (back) await api.stepLot(lot.id, { to: back.to, undoOf: back.id });
        else if (movedTo !== undefined) await api.stepLot(lot.id, { to: movedTo });
      },
      onUndone: () => {
        setFlash({ text: movedTo !== undefined ? 'Reopen undone. The lot is closed and back where it was.' : 'Reopen undone. The lot is closed again.', ok: true });
        void load();
      },
      onSettled: () => void load(),
    });
  }

  /**
   * The customer's other orders that a press on this one moves too. Forward:
   * those packed in the same box that have not had this step yet. Back: those
   * pressed together with it, still pressed - an undo takes them all back.
   */
  function boxMates(item: LotItem, key: string, on: boolean): LotItem[] {
    const others = items.filter((one) => one.id !== item.id && !isStopped(one.status as Parameters<typeof isStopped>[0]));
    const pressed = (one: LotItem) => Boolean(one.ticks[key]) || (key === 'delivered' && one.status === 'delivered');
    if (on) return item.parcelId ? others.filter((one) => one.parcelId === item.parcelId && !pressed(one)) : [];
    const tags = (one: LotItem) => pressTagsOf({ stageHistory: one.history });
    return pressedWith(key, tags(item), others, tags, pressed);
  }

  /** After an item's button or move: three minutes to take it back. */
  function offerItemUndo(itemName: string, undo: { id: string; until: string } | undefined, back: () => Promise<unknown>, redo = false) {
    if (!undo) return;
    offerUndo({
      label: redo ? `Undone: a step of ${itemName}` : `${itemName} updated`,
      until: undo.until,
      undo: async () => { await back(); },
      onUndone: () => { setFlash({ text: redo ? 'Step put back. Nobody was told.' : 'Undone. Nobody was told.', ok: true }); void load(); },
      redo,
      onSettled: () => void load(),
    });
  }

  async function confirmBypass() {
    if (!gate) return;
    const { targetAbsolute, details, label, missing } = gate;
    setGate(null);
    setConfirmingBypass(false);
    await run(label, async () => {
      /* Every missing button, in route order, one request per button for
         all the orders that need it - and the lot moves only if every one
         landed. Moving regardless would leave orders behind the lot. */
      for (let index = 0; index < targetAbsolute && index < route.steps.length; index += 1) {
        const step = route.steps[index]!;
        const key = step.trigger ?? (step.custom ? `custom:${step.id}` : null);
        if (!key) continue;
        const ids = missing.filter(({ item }) => !item.ticks[key]).map(({ item }) => item.id);
        if (ids.length === 0) continue;
        const { failed } = await api.setCheckpoints(ids, key, true);
        if (failed > 0) {
          throw new Error(`${failed} of ${ids.length} orders could not be updated, so the lot has not moved. Try again.`);
        }
      }
      offerLotUndo(await api.stepLot(lot.id, { to: targetAbsolute, ...details }));
    });
  }

  return (
    <div className="lotdetail">
      <BackBar onBack={onBack}>Lot</BackBar>

      {reopening && (
        <Modal title="Reopen this lot?" onClose={() => setReopening(false)}>
          <div className="stack">
            {lotStep >= 0 ? (
              <p style={{ margin: 0 }}>
                <strong>{lotTag(lot.name)}</strong> has already moved {lotStep + 1 === 1 ? '1 step' : `${lotStep + 1} steps`}, to{' '}
                <strong>{status}</strong>. To reopen it, {lotStep + 1 === 1 ? 'that step is' : 'those steps are'} undone
                first and it goes back to Closed, then it takes orders again until you close it.
              </p>
            ) : (
              <p style={{ margin: 0 }}>
                <strong>{lotTag(lot.name)}</strong> takes orders again until you close it.
              </p>
            )}
            <p className="notice notice--info" style={{ margin: 0 }}>
              ↩ You can undo this for 3 minutes. After that it shows on every customer&apos;s tracking, and they are told.
            </p>
            <button type="button" className="btn btn--block" disabled={busy}
              onClick={() => { setReopening(false); void reopenLot(); }}>
              {lotStep >= 0 ? `Undo ${lotStep + 1 === 1 ? 'the step' : `${lotStep + 1} steps`} and reopen` : 'Reopen lot'}
            </button>
            <button type="button" className="btn btn--quiet btn--block" onClick={() => setReopening(false)}>
              Keep it closed
            </button>
          </div>
        </Modal>
      )}

      {/* The lot, said once and properly: what it is called, which one it is,
          and what it is doing. Everything else is a section below. */}
      {/* The lot, said once and plainly: its name, where it is as one coloured
          word, how far along, and the one thing to do next. Everything else is
          a section below. */}
      <header className={`lothero lothero--${tone}`}>
        <div className="lothero__top">
          <h1 className="lothero__name">{lotTag(lot.name)}</h1>
          <span className="lothero__id">#{lotNo(route.lotNumber)}</span>
        </div>
        <div className="lothero__now">
          {/* Keyed by the step, so a move replays its arrival. */}
          <span className="lothero__badge lothero__state--arrive" key={lotStep}>
            <span className="lothero__pulse" aria-hidden="true" />
            <span title={status}>{statusShort}</span>
          </span>
          <span className="lothero__step">Step {Math.max(0, lotStep + 1)} of {lotSteps.length}</span>
          <InfoTip label="What customers see">
            Customers see this lot as <b><LotPhaseBadge phase={phase} /></b> on their order&apos;s tracking.
          </InfoTip>
        </div>
        <div className="lothero__bar" aria-hidden="true">
          <span style={{ '--p': `${((lotStep + 1) / Math.max(1, lotSteps.length)) * 100}%` } as CSSProperties} />
        </div>
        {(usualDays !== null || daysLeft !== null) && daysOnStep !== null && !lotIsDone(lot) && (
          <p className={`lothero__pace${late ? ' is-late' : ''}`} role={late ? 'status' : undefined}>
            Day {daysOnStep + 1} on this step{late ? ' - running late' : ''}
            {usualDays !== null && <> <DaysChip range={usualDays} lead="Usually" /></>}
            {daysLeft !== null && daysLeft.high > 0 && <> <DaysChip range={{ ...daysLeft, low: Math.max(1, daysLeft.low) }} lead="About" /> to go</>}
          </p>
        )}
        {contactNow && (
          <p className="lothero__pace">
            {contactNow.role}: <b>{contactNow.name}</b>
            {contactNow.contact && <> · {/^[+\d][\d\s-]{6,}$/.test(contactNow.contact)
              ? <a href={`tel:${contactNow.contact.replace(/[\s-]/g, '')}`}>{contactNow.contact}</a>
              : /@/.test(contactNow.contact) ? <a href={`mailto:${contactNow.contact}`}>{contactNow.contact}</a> : contactNow.contact}</>}
          </p>
        )}

        {/* What to do now, in one sentence, beside the button that does it. */}
        <div className="lothero__next">
          <div className="lothero__nexttext">
            <span className="lothero__nextlabel">{lotIsDone(lot) || done ? 'All done' : 'Next'}</span>
            <span>
              {lotTakesOrders(phase)
                ? 'Add orders. Close the lot when nothing more is going in.'
                : phase === 'closed' && lotStep < 0
                  ? 'Lot is closed. Move it to its first step when it ships.'
                  : nextStep && !done
                    ? <>Move it to <b>{renderStepText(nextStep.name, lane)}</b> when it gets there.</>
                    : done
                      ? 'Every order has reached its customer.'
                      : 'Tick Dispatched and Delivered on each order.'}
            </span>
          </div>
          {lotTakesOrders(phase) ? (
            <button type="button" id="lot-close" className="btn btn--sm lothero__cta" disabled={busy}
              onClick={() => void run(
                'Lot closed. It can move now.',
                async () => offerCloseUndo(await api.closeLot(lot.id, true)),
              )}>
              Close lot
            </button>
          ) : nextStep && !done ? (
            <button type="button" className="btn btn--sm lothero__cta" onClick={goMove}>
              Move lot ›
            </button>
          ) : null}
        </div>

        <div className="lothero__foot">
          <p className="lothero__line">
            {[
              `${totals.lines} ${totals.lines === 1 ? 'order' : 'orders'}`,
              totals.valueMinor > 0 ? formatMoney(totals.valueMinor) : null,
              totals.weightGrams > 0 ? formatWeight(totals.weightGrams) : null,
            ].filter(Boolean).join(' · ')}
          </p>
          <span className="lothero__tools">
            {lot.status === 'filled' && !lotIsDone(lot) && !done && (
              <button type="button" className="lothero__link" disabled={busy}
                aria-busy={reopenBusy}
                onClick={() => setReopening(true)}>
                {reopenBusy ? <><Spinner size={13} label="Reopening" /> Reopening…</> : 'Reopen lot'}
              </button>
            )}
            {items.length > 0 && (
              <button type="button" className="lothero__link"
                onClick={() => downloadManifest(lot, route, items)}>
                ⬇ Manifest
              </button>
            )}
          </span>
        </div>
      </header>

      <nav className="lotnav" aria-label="This lot">
        {LOT_SECTIONS.map((entry) => (
          <button key={entry.id} type="button"
            className={`lotnav__tab${section === entry.id ? ' is-on' : ''}`}
            aria-current={section === entry.id}
            title={entry.hint}
            onClick={() => setSection(entry.id)}>
            <Icon name={entry.icon} size={16} />
            <span className="lotnav__label">{entry.label}</span>
          </button>
        ))}
      </nav>

      {flash && <p className={`notice notice--${flash.ok ? 'ok' : 'error'}`}>{flash.text}</p>}
      {error && data && <ErrorNotice message={error} />}

      {section === 'people' && (
        <div className="stack">
          {customers
            ? <Fragment key={joined}>
                {customers({ onChanged: () => void load(), onTracking: goMove, onCrew: () => setSection('crew') })}
              </Fragment>
            : people
              ? <LotPeople board={people} onChanged={setPeople} onError={setError} />
              : <SkelCards n={3} h={92} mark={false} chips={1} />}

          {/* Sold, bound for a lot, in none - which before this screen existed
              was a list nobody could see. Shut, because most of the time there
              is nothing in it. */}
          <div className="card card--pad stack">
            <button type="button" className="disclose" aria-expanded={adding}
              onClick={() => setAdding(!adding)}>
              <Icon name={adding ? 'down' : 'right'} size={14} />
              Orders waiting for a lot
              <span className="faint">{adding ? 'hide' : 'add them to this one'}</span>
            </button>
            {adding && (
              <AddItemsPanel
                lotId={lot.id}
                closed={!lotTakesOrders(phase)}
                moved={lotStep >= 0}
                onReopened={(quiet) => {
                  setFlash({ text: quiet ? 'Lot reopened. It had only just closed, so its customers were never told either way.' : 'Lot reopened. Its customers have been told, and you can add orders now.', ok: true });
                  void load();
                }}
                onClose={() => setAdding(false)}
                onAdded={() => { setAdding(false); setJoined((count) => count + 1); void load(); }}
              />
            )}
          </div>
        </div>
      )}

      {section === 'tracking' && (
        <div className="stack">
          <div id="lot-tracking">
          {/* The same card an order's own tracking is: a headline for where the
              lot is, how far along, and the steps below it. */}
          <TrackHero
            icon={done ? '✅' : lotStep < 0 ? (phase === 'closed' ? '🔒' : '📥') : stepEmoji(lotSteps[lotStep]!, lotStep)}
            now={lotStep < 0 ? (phase === 'closed' ? 'Ready to move' : phase === 'reopened' ? 'Taking a few more orders' : 'Nothing dispatched yet') : status}
            sub={<>
              <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ minWidth: 0 }}>
                  {lotTag(lot.name, lot.lotNumber)} <span className="lotname__no">({lotNo(route.lotNumber)})</span>
                  {laneFlags(lot) ? ` ${laneFlags(lot)}` : ''}
                </span>
                <LotPhaseBadge phase={phase} />
              </span>
              <span style={{ display: 'block', marginTop: 4 }}>
                {route.name}
              </span>
            </>}
            done={Math.max(0, lotStep + 1)} total={lotSteps.length}>
            <div className="trk__ladder">
            {/* Sliced, and every index translated back before it leaves: the
                store keeps one position into the whole route, so nothing
                downstream has to know this screen shows half of it. */}
            <Ladder
              brief
              steps={lotSteps}
              /* A lot further back than filling still moves onto its own first step next. */
              current={Math.max(lotStep, -1)}
              /* Its first step can be taken back too: to the rung before, where it sat closed. */
              backTo={route.offset > 0 ? -1 : 0}
              history={data.history}
              days={shopDays?.steps}
              /* Where the crate is unpacked: from the rung after it, each item
                 is dispatched and delivered on its own, from its own order. */
              leaveAt={itemLeaveIndex(route) - route.offset}
              /* Before the lot each order is moved on its own card. */
              preNote={
                <a href="#orders"
                  onClick={(event) => { event.preventDefault(); setSection('people'); }}>
                  Go to orders
                </a>
              }
              leaveNote={
                <button type="button" className="ladder__leave-go"
                  onClick={() => document.getElementById('lot-items')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
                  Update items one by one <Icon name="down" size={11} />
                </button>
              }
              busy={busy}
              vars={lane}
              /* Only the rungs the lot can actually reach: from where it is
                 back to its first step, and on to where it is unpacked. A
                 finished lot moves no further at all. */
              moveUpTo={done ? -1 : crateEnd - route.offset}
              whose={items.length === 0
                ? 'Nothing is riding in this lot yet, so this is a note to yourself.'
                : items.length === 1 ? 'The customer in this lot reads it.' : `Every one of the ${items.length} customers in this lot reads it.`}
              onMove={done ? undefined : (to, details) =>
                requestMove(to + route.offset, details, '')}
              onMoveNext={done ? undefined : (to) => requestMove(to + route.offset, undefined, '')}
              onNote={(text, at) => run('Note added.', () =>
                api.noteOnLot(lot.id, text, at + route.offset).then(() => {}))}
            />
            </div>

            {nextStep && !done && holding.length > 0 && (
              <p className="notice notice--info lotgate__hint">
                ⏳ {holding.length === 1 ? '1 order is' : `${holding.length} orders are`} not ready yet, so the
                lot can&apos;t go to <b>{renderStepText(nextStep.name, lane)}</b>.{' '}
                <button type="button" className="ladder__act ladder__act--move"
                  onClick={() => setGate({ targetAbsolute: nextAt, label: '', missing: holding })}>
                  Show which
                </button>
              </p>
            )}
            {nextStep && !done ? (
              /* The same lot button every order riding in this lot carries on its card. */
              <button className="btn btn--block" disabled={busy}
                onClick={() => requestMove(nextAt, undefined, '')}>
                🚢 Move lot to {renderStepText(nextStep.name, lane)}
              </button>
            ) : done ? (
              <p className="notice notice--ok">Finished. Every order in this lot has reached its customer.</p>
            ) : unpacked ? (
              <p className="notice notice--info">
                📦 Unpacked. Each item now goes to its own buyer: tick <b>Dispatched</b> and then <b>Delivered</b> on
                every item below. The lot closes itself once the last one arrives.
              </p>
            ) : (
              <p className="notice notice--ok">{status}. Nothing further to do.</p>
            )}
          </TrackHero>
          </div>

          {moving && (
            <LotMoveDialog lotId={lot.id} onClose={() => setMoving(false)}
              onMoved={async () => { await load(); setPeople(null); }} />
          )}

          {undoAsk && (
            <UndoStepDialog name={undoAsk.name} pending={undoAsk.pending} who={undoAsk.who} busy={busy}
              onConfirm={() => {
                const pending = undoAsk.recheck();
                // The three minutes ran out while it was open: say what happens now instead.
                if (undoAsk.pending && !pending) { setUndoAsk({ ...undoAsk, pending: false }); return; }
                const go = undoAsk.go;
                setUndoAsk(null);
                go(pending);
              }}
              onClose={() => setUndoAsk(null)} />
          )}

          {asking && (
            <Modal title={asking.title} onClose={() => setAsking(null)}>
              <div className="stack">
                <p>{asking.text}</p>
                <button type="button" className="btn btn--block" disabled={busy}
                  onClick={() => { const go = asking.go; setAsking(null); go(); }}>
                  {asking.yes}
                </button>
                <button type="button" className="btn btn--quiet btn--block" onClick={() => setAsking(null)}>
                  Cancel
                </button>
              </div>
            </Modal>
          )}

          <div id="lot-items" className="ocusts">
            <div className="row row--between">
              <h2>Orders, by customer</h2>
              <span className="faint">{items.length} {items.length === 1 ? 'order' : 'orders'}</span>
            </div>

            {items.length === 0 ? (
              <p className="muted">
                Nothing in this lot yet. Add the orders your customers have already placed.
              </p>
            ) : (
              itemsByCustomer(items).map(({ key, name, handle, rows }) => (
                <section key={key} className="ocust">
                  <header className="ocust__head">
                    <Avatar name={name} size={36} />
                    <div className="ocust__who">
                      <CustomerShop.Provider value={data.lot.sellerId}>
                        <BuyerName buyer={{ name, handle }} buyerId={key} className="ocust__name" />
                      </CustomerShop.Provider>
                      <span className="ocust__meta">{rows.length} {rows.length === 1 ? 'order' : 'orders'}</span>
                    </div>
                  </header>
                  <div className="orows">
                  {rows.map((item) => (
                <LotItemRow
                  key={item.id}
                  item={item}
                  lotId={lot.id}
                  lotStep={route.currentStep}
                  vars={{ origin: lot.originCountry, destination: lot.destinationCountry }}
                  steps={route.steps}
                  others={others}
                  busy={busy}
                  box={(key, on) => boxMates(item, key, on)}
                  onTick={async (key, on) => {
                    /* Packed in one box with the customer's other orders: the box moves on as one -
                       all of them or none, with one undo - as it does from the order cards. */
                    const mates = boxMates(item, key, on);
                    if (mates.length > 0) {
                      const all = [item, ...mates];
                      const ids = all.map((one) => one.id);
                      const shipment = on && key === 'dispatched'
                        ? await askShipment(`${all.length} orders in one box: one AWB goes on all of them.`)
                        : undefined;
                      if (shipment === null) return;
                      await run(`${all.length} orders in the box updated.`, () => api.setBox(ids, key, on, { ...shipment, pack: !on && key === 'packed' }).then((result) => {
                        if (!result.undo) return;
                        const undo = result.undo;
                        offerUndo({
                          label: on ? `${all.length} orders in the box updated` : `Undone on ${all.length} orders`,
                          until: undo.until,
                          undo: async () => { await api.setBox(ids, key, !on, { undoOf: undo.id, pack: on && key === 'packed' }); },
                          onUndone: () => { setFlash({ text: on ? 'Undone. Nobody was told.' : 'Step put back. Nobody was told.', ok: true }); void load(); },
                          redo: !on,
                          onSettled: () => void load(),
                        });
                      }));
                      return;
                    }
                    /* Dispatched goes out with its AWB, asked here first. */
                    const shipment = on && key === 'dispatched'
                      ? await askShipment(`${item.itemName}: add the courier and AWB so the customer can track it.`)
                      : undefined;
                    if (shipment === null) return;
                    await run('Item updated.', () => api.setCheckpoint(item.id, key, on, shipment).then((result) =>
                      offerItemUndo(item.itemName, result.undo, () =>
                        api.setCheckpoint(item.id, key, !on, undefined, result.undo!.id), !on)));
                  }}
                  onLot={() => document.getElementById('lot-tracking')
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  onMove={(to, details) => (to < item.currentStep ? setUndoAsk({
                    name: renderStepText(route.steps[item.currentStep]?.name ?? 'This step', lane),
                    who: item.buyerName,
                    pending: Boolean(pendingOf([...item.history].reverse().find((event) => typeof event.undoFrom === 'number'))),
                    recheck: () => pendingOf([...item.history].reverse().find((event) => typeof event.undoFrom === 'number')),
                    go: (pending) => void run(pending ? 'Undone. Nobody was told.' : `Item moved back to ${renderStepText(route.steps[to]?.name ?? 'that step', lane)}.`, () => (pending
                      ? api.stepItem(item.id, { to, undoOf: pending.id }).then(() => {})
                      : api.stepItem(item.id, { to, ...details }).then((result) =>
                        offerItemUndo(item.itemName, result.undo, () =>
                          api.stepItem(item.id, { to: result.undo!.to, undoOf: result.undo!.id }), true)))),
                  }) : setAsking({
                    title: 'Move this one item?',
                    text: <>Only <strong>{item.itemName}</strong> moves, to <strong>{renderStepText(route.steps[to]?.name ?? 'that step', lane)}</strong>.
                      {' '}{item.buyerName} reads it; the rest of the lot stays where it is.</>,
                    yes: 'Move this item',
                    go: () => void run(`Item moved to ${renderStepText(route.steps[to]?.name ?? 'that step', lane)}.`, () =>
                      api.stepItem(item.id, { to, ...details }).then((result) =>
                        offerItemUndo(item.itemName, result.undo, () =>
                          api.stepItem(item.id, { to: result.undo!.to, undoOf: result.undo!.id })))),
                  }))}
                  onNote={(text, at) =>
                    run('Note added.', () => api.stepItem(item.id, { note: text, at }).then(() => {}))}
                  onRelot={(to) =>
                    run('Item moved to another lot.', () =>
                      api.assignOrderToLot(item.id, { lotId: to }).then(() => {}), true)}
                />
                  ))}
                  </div>
                </section>
              ))
            )}
          </div>

          {gate && (() => {
            const count = gate.missing.length;
            const one = count === 1;
            const it = one ? 'it' : 'them';
            const target = renderStepText(route.steps[gate.targetAbsolute]?.name ?? 'the next step', lane);
            const rows = gate.missing.map((row) => ({ ...row, plain: notYet(row.needs.key, row.needs.step, lane) }));
            /* All held back for the same reason: say that reason in the title. */
            const same = rows.every((row) => row.needs.key === rows[0]!.needs.key) ? rows[0]!.plain : null;
            const orders = one ? '1 order is' : `${count} orders are`;
            const title = confirmingBypass
              ? (one ? 'Mark it done and move the lot?' : 'Mark them done and move the lot?')
              : same ? `${orders} ${same.short}` : `${orders} not ready yet`;
            return (
            <Modal title={title} onClose={() => { setGate(null); setConfirmingBypass(false); }}>
              {!confirmingBypass ? (
                <div className="stack">
                  <p style={{ margin: 0 }}>
                    All orders in a lot move together. The lot can&apos;t go to <strong>{target}</strong> until{' '}
                    {one ? 'this order is ready' : 'every order is ready'}.
                  </p>
                  <ul className="lotgate">
                    {rows.map(({ item, plain }) => (
                      <li key={item.id} className="lotgate__row">
                        <span className="lotgate__who">
                          <b>{item.itemName}</b>
                          <span className="faint">{item.buyerName}</span>
                          <span className="lotgate__why">⏳ {plain.short.charAt(0).toUpperCase() + plain.short.slice(1)}</span>
                        </span>
                        <Link className="ladder__act ladder__act--move" to={`/order/${encodeURIComponent(item.id)}`}>
                          Open
                        </Link>
                      </li>
                    ))}
                  </ul>
                  <div className="lotgate__todo">
                    <b>What to do</b>
                    <ol>
                      <li>Find {it} in the list and {same?.fix ? `mark ${it} as ${same.fix}` : 'press the next button'}.</li>
                      <li>Not coming? Cancel {it}.</li>
                      <li>Then move the lot.</li>
                    </ol>
                  </div>
                  <button type="button" className="btn btn--block"
                    onClick={() => {
                      setGate(null);
                      setConfirmingBypass(false);
                      document.getElementById('lot-items')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}>
                    {one ? 'Show me the order' : 'Show me the orders'}
                  </button>
                  <button type="button" className="btn btn--ghost btn--block"
                    onClick={() => setConfirmingBypass(true)}>
                    {one ? 'It is done. Mark it and move the lot' : 'They are done. Mark them and move the lot'}
                  </button>
                </div>
              ) : (
                <div className="stack">
                  <p style={{ margin: 0 }}>
                    We will mark {one ? 'this order' : `these ${count} orders`} as done. Then the lot moves to{' '}
                    <strong>{target}</strong>.
                  </p>
                  <p className="faint" style={{ margin: 0 }}>
                    {one ? 'The customer gets' : 'Each customer gets'} an update for every step.
                  </p>
                  <button type="button" className="btn btn--block" disabled={busy}
                    onClick={() => void confirmBypass()}>
                    {busy ? 'Updating…' : 'Yes, mark and move'}
                  </button>
                  <button type="button" className="btn btn--quiet btn--block"
                    onClick={() => setConfirmingBypass(false)}>
                    Back
                  </button>
                </div>
              )}
            </Modal>
            );
          })()}
        </div>
      )}

      {section === 'crew' && (
        <CrewCard lot={lot} busy={busy} onRun={run} />
      )}

      {section === 'costs' && (
        <LotCostCard lot={lot} orders={data.orders} items={items} onSaved={() => void load()} />
      )}

      {section === 'settings' && (
        <LotSettings lot={lot} storeId={storeId} routeName={route.name} routeSummary={summarise(route.steps, lane)}
          stepCount={route.steps.length} status={status} done={done}
          listings={listings} orders={data.orders} busy={busy} run={run}
          onEdit={() => setEditing(true)} onReroute={() => setRerouting(true)}
          onMoved={() => void load(true)} onDeleted={onBack} />
      )}

      {editing && (
        <EditLotDialog lot={lot} onCancel={() => setEditing(false)}
          onSaved={() => { setEditing(false); void load(); }} />
      )}

      {rerouting && (
        <ChangeRouteDialog lot={lot} storeId={storeId} current={route}
          onCancel={() => setRerouting(false)}
          onSaved={() => { setRerouting(false); void load(); }} />
      )}
    </div>
  );
}

/**
 * A lot's settings: what it is, how it travels, what feeds it, and deleting it.
 *
 * Sold items with no lot sit here too, one tap from going in - the question
 * a seller has open on this page is "what belongs in this lot", and listings
 * that feed it only answer it for orders not yet made.
 */
function LotSettings({ lot, storeId, routeName, routeSummary, stepCount, status, done, listings, orders, busy, run, onEdit, onReroute, onMoved, onDeleted }: {
  lot: Lot;
  storeId?: string;
  routeName: string;
  routeSummary: string;
  stepCount: number;
  /** Where it is, in a word or two: Filling, Closed, or the step it is on. */
  status: string;
  done: boolean;
  listings: LotContents['listings'];
  orders: Order[];
  busy: boolean;
  run: (label: string, fn: () => Promise<void>, membership?: boolean) => Promise<void>;
  onEdit: () => void;
  onReroute: () => void;
  /** Items were moved out to another lot. */
  onMoved: () => void;
  onDeleted: () => void;
}) {
  const toast = useToast();
  const [waiting, setWaiting] = useState<CandidateItem[] | null>(null);
  const [deleting, setDeleting] = useState<'ask' | 'move' | null>(null);
  const [gone, setGone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [waitingFailed, setWaitingFailed] = useState(false);
  const loadWaiting = useCallback(() => {
    setWaitingFailed(false);
    void api.lotCandidates(lot.id).then((result) => setWaiting(result.items)).catch(() => setWaitingFailed(true));
  }, [lot.id]);
  useEffect(() => { loadWaiting(); }, [loadWaiting]);

  /* What has to leave before the lot can go: every live item. Delivered ones
     cannot leave, and keep the lot as their record. */
  const live = orders.filter((order) => !isStopped(order.status));
  const delivered = live.filter((order) => order.status === 'delivered').length;
  const inside = live.filter((order) => order.status !== 'delivered');
  const lane = laneFlags(lot);

  async function remove() {
    setGone(true);
    setError(null);
    try {
      await api.deleteLot(lot.id);
      toast(`${lotTag(lot.name, lot.lotNumber)} deleted.`, 'ok');
      setDeleting(null);
      onDeleted();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not delete the lot.');
      setGone(false);
    }
  }

  return (
    <div className="lotset">
      {/* What it is: the name the shop knows it by, the number customers see, and where it goes. */}
      <section className="card card--pad lotset__hero">
        <div className="lotset__head">
          <div className="lotset__title">
            <span className="lotset__kicker">LOT {lotNo(lot.lotNumber) ?? '—'}</span>
            <h2>{lotTag(lot.name)}</h2>
            {lane && <span className="lotset__lane">{countryLine(lot)}</span>}
          </div>
          <button type="button" className="btn btn--quiet btn--sm" onClick={onEdit}>
            <Icon name="compose" size={14} /> Edit
          </button>
        </div>
        <dl className="lotset__facts">
          <div><dt>Now</dt><dd>{status}</dd></div>
          <div><dt>Items</dt><dd>{live.length}</dd></div>
          <div><dt>Est. dispatch</dt><dd>{lot.estimatedDispatchAt ? formatDate(lot.estimatedDispatchAt) : 'Not set'}</dd></div>
        </dl>
        <p className="lotset__hint">Customers see the lot number and countries, never the name.</p>
      </section>

      {/* How it travels: the route's steps are every customer's tracking. */}
      <section className="card card--pad lotset__block">
        <div className="lotset__bar">
          <h3>Route</h3>
          {!done && <button type="button" className="btn btn--quiet btn--sm" onClick={onReroute}>Change</button>}
        </div>
        <div className="lotset__route">
          <span className="lotset__icon" aria-hidden="true">🚚</span>
          <div style={{ minWidth: 0 }}>
            <div className="lotset__name">{routeName} <span className="lotset__count">{stepCount} steps</span></div>
            <div className="lotset__sub">{routeSummary}</div>
          </div>
        </div>
      </section>

      {/* Sold and in no lot: one tap puts each in this one. */}
      {!done && (
        <section className="card card--pad lotset__block">
          <div className="lotset__bar">
            <h3>Items sold that are not in a lot</h3>
            {waiting && waiting.length > 0 && <span className="lotset__count">{waiting.length}</span>}
          </div>
          {waitingFailed ? <LoadFailed what="these items" onRetry={loadWaiting} /> : waiting === null ? <SkelRows n={2} /> : waiting.length === 0 ? (
            <p className="lotset__empty">Every item sold is in a lot.</p>
          ) : (
            <ul className="lotset__list">
              {waiting.map((item) => (
                <li key={item.id} className="lotset__row">
                  <span className="lotset__rowtext">
                    <span className="lotset__name">{item.itemName}{item.quantity > 1 ? ` ×${item.quantity}` : ''}</span>
                    <span className="lotset__sub">{item.buyerName}</span>
                  </span>
                  <button type="button" className="btn btn--sm" disabled={busy || lot.status === 'filled'}
                    onClick={() => void run(`${item.itemName} added to this lot.`, async () => {
                      await api.addItemsToLot(lot.id, [item.id]);
                      loadWaiting();
                    }, true)}>
                    Add
                  </button>
                </li>
              ))}
            </ul>
          )}
          {lot.status === 'filled' && waiting && waiting.length > 0 && (
            <p className="lotset__empty">This lot is closed. Reopen it to add items.</p>
          )}
        </section>
      )}

      {/* Listings whose new orders land here without anybody filing them. */}
      <section className="card card--pad lotset__block">
        <div className="lotset__bar">
          <h3>Listings that feed this lot</h3>
          {listings.length > 0 && <span className="lotset__count">{listings.length}</span>}
        </div>
        <p className="lotset__hint">New orders of these go straight into this lot.</p>
        {listings.length === 0 ? (
          <p className="lotset__empty">None yet. Tick “Send future orders straight into this lot” when you add an order.</p>
        ) : (
          <ul className="lotset__list">
            {listings.map((listing) => (
              <li key={listing.id} className="lotset__row">
                <span className="lotset__rowtext"><span className="lotset__name">{listing.title}</span></span>
                <button type="button" className="btn btn--quiet btn--sm" disabled={busy}
                  onClick={() => void run('Stopped feeding this lot.', () =>
                    api.assignToLot(lot.id, [listing.id], true).then(() => {}), true)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Deleting: only an empty lot, so nobody's parcel loses its tracking. */}
      <section className="card card--pad lotset__block lotset__danger">
        <div className="lotset__bar">
          <h3>Delete this lot</h3>
        </div>
        <p className="lotset__hint">
          {delivered > 0
            ? `${delivered === 1 ? 'An item has' : `${delivered} items have`} already been delivered from this lot, so it stays as ${delivered === 1 ? 'its' : 'their'} record.`
            : inside.length > 0
              ? `${inside.length === 1 ? 'The item' : `All ${inside.length} items`} in it move${inside.length === 1 ? 's' : ''} to another lot first.`
              : 'It is empty, so nothing else changes.'}
        </p>
        <button type="button" className="btn btn--danger btn--sm" style={{ justifySelf: 'start' }}
          disabled={delivered > 0} onClick={() => { setError(null); setDeleting(inside.length > 0 ? 'move' : 'ask'); }}>
          Delete lot
        </button>
      </section>

      {deleting === 'ask' && (
        <Modal title={`Delete ${lotTag(lot.name, lot.lotNumber)}?`} onClose={() => setDeleting(null)}>
          <div className="stack">
            <p style={{ margin: 0 }}>The lot is deleted for good.{listings.length > 0 ? ' Its listings stop feeding it.' : ''}</p>
            {error && <ErrorNotice message={error} />}
            <button type="button" className="btn btn--danger btn--block" disabled={gone} onClick={() => void remove()}>
              {gone ? 'Deleting…' : 'Delete lot'}
            </button>
            <button type="button" className="btn btn--quiet btn--block" onClick={() => setDeleting(null)}>Keep it</button>
          </div>
        </Modal>
      )}
      {deleting === 'move' && (
        <FileIntoLot rows={inside} ownerId={storeId} from={{ id: lot.id, name: lotTag(lot.name, lot.lotNumber) }}
          onClose={() => setDeleting(null)}
          onDone={(said: string) => { toast(said, 'ok'); setDeleting('ask'); onMoved(); }} />
      )}
    </div>
  );
}

/** "🇩🇪 Germany → 🇮🇳 India", or one side when only one is set. */
function countryLine(lot: Lot): string {
  const side = (country: string | null | undefined) => (country?.trim() ? `${countryFlag(country)} ${country}` : '?');
  return `${side(lot.originCountry)} → ${side(lot.destinationCountry)}`;
}

/**
 * The lot's manifest as a spreadsheet: what the forwarder, the handler and
 * the customs broker each ask for, without the seller copying it out by hand.
 */
function downloadManifest(lot: Lot, route: LotRouteView, items: LotItem[]) {
  const lane = { origin: lot.originCountry, destination: lot.destinationCountry };
  const rows = [
    ['Lot', 'Item', 'Condition', 'Quantity', 'Buyer', 'Buyer handle', 'Status', 'Step'],
    ...items.map((item) => [
      `LOT ${lotNo(route.lotNumber)}`, item.itemName, item.condition, item.quantity, item.buyerName,
      item.buyerHandle ? `@${item.buyerHandle}` : '', item.status,
      renderStepText(route.steps[item.currentStep]?.name ?? '', lane),
    ]),
  ];
  const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = ['LOT', lotNo(route.lotNumber) ?? lot.id, 'manifest.csv'].join('_');
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A brief glow on what the seller was just brought to, so the eye lands on it. */
function spotlight(el: Element) {
  el.classList.remove('is-spotlit');
  // Restarted, not stacked, when the same thing is pointed at twice.
  void (el as HTMLElement).offsetWidth;
  el.classList.add('is-spotlit');
  window.setTimeout(() => el.classList.remove('is-spotlit'), 2400);
}

/** A step's wording cut to its verb and flag: "Dispatched from the 🇩🇪 Germany warehouse" is "Dispatched 🇩🇪". */
function shortStatus(text: string): string {
  const said = text.replace(/\s+/g, ' ').trim();
  if (said.length <= 18) return said;
  const flag = /[\u{1F1E6}-\u{1F1FF}]{2}/u.exec(said)?.[0];
  const head = said.split(/:\s|\s(?:from|at|to|in|into|for|with|by|via|on)\s/i)[0]!.trim();
  const cut = head.length > 18 ? `${clip(head, 17).trimEnd()}…` : head;
  return flag && !cut.includes(flag) ? `${cut} ${flag}` : cut;
}
