import { NewLotButton } from '../components/NewLotButton';
import { LotPickBody, lotHasMoved } from '../components/FileIntoLot';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { lotDraftWaitingAt } from '../lotDraft';
import { countryFlag } from '@shared/countries';
import { CHECKPOINT_CARD_WORDS, furthestStep } from '@shared/board';
import { lotIsDone, lotPhase } from '@shared/fulfilment';
import { ClosedLotNotice } from '../components/ClosedLotNotice';
import { LotPhaseBadge, lotLabel } from '../components/LotName';
import { BackBar } from '../components/ScrollManager';
import { lotNo, lotNumberFrom, lotTag as lotTagOf } from '@shared/routes';
import type { Lot } from '@shared/models';
import { ConditionTag } from '../components/ConditionTag';
import type { StoreAccess } from '@shared/stores';
import { ApiRequestError, api, type LotSummary, type LotsResponse, type SaleRow } from '../api';
import { Avatar, EmptyState, ErrorNotice, Icon, LoadFailed, Modal, Thumb } from '../components/ui';
import { SegPill } from '../components/SegPill';
import { SkelBlock, SkelCards, SkelRows } from '../components/PageSkeletons';
import { formatMoney, timeAgo } from '../format';
import { reducedMotion } from '../motion';
import { useShopBase, stateOf, FileIntoLot, Later } from './ShopParts';
import { Orders } from './ShopOrders';
import { onDemand } from '../onDemand';

/* The shop console. Lots: orders that ship together. */

const LotDetail = onDemand(() => import('./LotsPage').then((module) => module.LotDetail), 'part');
const NewLotForm = onDemand(() => import('./LotsPage').then((module) => module.NewLotForm), 'part');

/**
 * Every order of the shop's still not in a lot: active, imported, and bound
 * for one. Only orders go into a lot - a listing never does on its own - so
 * an import with no buyer yet is not waiting on anything. The Sell-home tile
 * and the Lots tab's waiting note both open this.
 */
function Unlotted({ store, onBack }: {
  store: StoreAccess;
  onBack: () => void;
}) {
  const base = useShopBase();
  const navigate = useNavigate();
  const [orders, setOrders] = useState<SaleRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shipping, setShipping] = useState(false);
  /** One order being put in a lot from its own card. */
  const [filing, setFiling] = useState<SaleRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    void api.sales(store.ownerId)
      .then((sales) => {
        setOrders(sales.orders.filter((row) => row.awaitingLot && stateOf(row) === 'active'));
      })
      .catch((err: unknown) =>
        setError(err instanceof ApiRequestError ? err.message : 'Could not load what is waiting for a lot.'));
  }, [store.ownerId]);
  useEffect(load, [load]);

  return (
    <div className="stack">
      <BackBar onBack={onBack}>Not in a lot yet</BackBar>
      <div>
        <p className="faint">Their buyers see no shipment tracking until they are in one.</p>
      </div>
      {error && <ErrorNotice message={error} />}
      {notice && <p className="notice notice--ok" role="status">{notice}</p>}

      {!orders ? (
        !error && <SkelCards n={2} />
      ) : (
        <>
          {orders.length > 0 && (
            <button type="button" className="btn" style={{ justifySelf: 'start' }}
              onClick={() => { setNotice(null); setShipping(true); }}>
              Ship them together
            </button>
          )}
          <section className="stack">
            <h3 className="card__title">Active orders · {orders.length}</h3>
            {orders.length === 0 ? (
              <p className="faint">Every active order is in a lot.</p>
            ) : (
              <div className="wcards">
                {orders.map((row) => (
                  <WaitingOrderCard key={row.id} row={row}
                    onFile={() => { setNotice(null); setFiling(row); }}
                    onOpen={() => navigate(`${base}?tab=payments&show=nolot`, { state: { focusOrder: row.id } })} />
                ))}
              </div>
            )}
          </section>

        </>
      )}
      {filing && (
        <FileIntoLot rows={[filing]} store={store} onClose={() => setFiling(null)}
          onDone={(said) => { setFiling(null); setNotice(said); load(); }} />
      )}
      {shipping && orders && (
        <ShipTogether store={store} orders={orders} onClose={() => setShipping(false)}
          onDone={(said) => { setShipping(false); setNotice(said); load(); }} />
      )}
    </div>
  );
}

/** Days since an order was placed, whole. */
function daysSince(at: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(at).getTime()) / 86_400_000));
}

/**
 * An order sold and waiting for a lot, as a card: what was bought, by whom,
 * whether the money is in, and how long it has waited - with the one job it
 * needs, putting it in a lot, as the main button. A week without a lot turns
 * its edge amber, since the buyer has been without tracking that long.
 */
function WaitingOrderCard({ row, onFile, onOpen }: {
  row: SaleRow;
  onFile: () => void;
  onOpen: () => void;
}) {
  const days = daysSince(row.createdAt);
  const late = days >= 7;
  const due = row.outstandingMinor > 0;
  return (
    <article className={`wcard${late ? ' wcard--late' : ''}`}>
      <div className="wcard__top">
        <Thumb seed={row.listingId} label={row.itemName} photo={row.photoUrl ? { url: row.photoUrl } : null}
          className="thumb wcard__thumb" />
        <div className="wcard__body">
          <span className="wcard__title">{row.itemName}</span>
          <span className="wcard__tags">
            <ConditionTag condition={row.condition} />
            {row.quantity > 1 && <span className="badge">× {row.quantity}</span>}
            {row.privateDeal && <span className="badge badge--accent">Private deal</span>}
          </span>
          <span className="wcard__buyer">
            <Avatar name={row.buyer.name} size={20} />
            <span className="wcard__who">{row.buyer.name}{row.buyer.handle ? <span className="faint"> · @{row.buyer.handle}</span> : null}</span>
          </span>
        </div>
      </div>
      <div className="wcard__facts">
        <span className="wcard__fact">
          <span className="wcard__label">Total</span>
          <b>{formatMoney(row.totalMinor, row.currency)}</b>
        </span>
        <span className="wcard__fact">
          <span className="wcard__label">Payment</span>
          {due
            ? <span className="badge badge--warn">{formatMoney(row.outstandingMinor, row.currency)} due</span>
            : <span className="badge badge--ok">Paid</span>}
        </span>
        <span className="wcard__fact">
          <span className="wcard__label">Waiting</span>
          <span className={late ? 'wcard__late' : ''}>{days === 0 ? 'Today' : days === 1 ? '1 day' : `${days} days`}</span>
        </span>
      </div>
      <div className="wcard__actions">
        <button type="button" className="btn btn--sm" onClick={onFile}>📦 Add to a lot</button>
        <button type="button" className="btn btn--sm btn--quiet" onClick={onOpen}>Open order</button>
      </div>
    </article>
  );
}

/**
 * One lot for many orders at once: an open lot or a new one, and whichever of
 * the active orders not in a lot go into it. Everything
 * starts ticked - shipping them together is the point - and the seller
 * unticks what belongs to another run.
 */
function ShipTogether({ store, orders, onClose, onDone }: {
  store: StoreAccess;
  orders: SaleRow[];
  onClose: () => void;
  /** Handed what to tell the seller, once the lot has them. */
  onDone: (said: string) => void;
}) {
  const [lots, setLots] = useState<LotSummary[] | null>(null);
  /** The open lot picked to fill. */
  const [lotId, setLotId] = useState('');
  const [orderIds, setOrderIds] = useState<Set<string>>(() => new Set(orders.map((row) => row.id)));
  /** Picked items held while the new lot's details are filled in. */
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [lotsFailed, setLotsFailed] = useState(false);
  const loadLots = useCallback(() => {
    setLotsFailed(false);
    void api.myLots(store.isOwner ? undefined : store.ownerId)
      .then((result) => {
        const open = result.lots.filter((entry) => !lotIsDone(entry.lot));
        setLots(open);
        setLotId(open.length === 1 ? open[0]!.lot.id : '');
      })
      .catch(() => setLotsFailed(true));
  }, [store.ownerId, store.isOwner]);
  useEffect(loadLots, [loadLots]);

  const toggle = (set: Set<string>, id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };
  const count = orderIds.size;
  const picked = lots?.find((entry) => entry.lot.id === lotId)?.lot ?? null;
  /* Nothing goes into a closed lot: it is said here, with the way to reopen it. */
  const pickedClosed = picked?.status === 'filled';
  const reopened = (lot: Lot) => setLots((current) => current && current.map((entry) => (
    entry.lot.id === lot.id ? { ...entry, lot } : entry)));

  async function fill(lot: Lot) {
    setBusy(true);
    setError(null);
    try {
      // One request for every order - not one per item.
      const added = orderIds.size > 0 ? (await api.addItemsToLot(lot.id, [...orderIds])).added : 0;
      const parts = [added > 0 ? (added === 1 ? '1 order' : `${added} orders`) : null].filter(Boolean);
      const left = orderIds.size - added;
      onDone(`${parts.length > 0 ? parts.join(' and ') : 'Nothing'} filed into ${lotLabel(lot)}.${
        left > 0 ? ` ${left === 1 ? '1 order' : `${left} orders`} could not go in and ${left === 1 ? 'is' : 'are'} still waiting.` : ''}`);
    } catch (err) {
      setCreating(false);
      setError(err instanceof ApiRequestError ? err.message : 'That did not work.');
      setBusy(false);
    }
  }

  if (creating) {
    return (
      <Modal title="New lot" onClose={onClose}>
        {busy ? <p className="muted">Filing {count === 1 ? '1 item' : `${count} items`}…</p> : (
          <Later><NewLotForm bare storeId={store.isOwner ? undefined : store.ownerId} onCancel={() => setCreating(false)} onDone={(lot) => void fill(lot)} /></Later>
        )}
      </Modal>
    );
  }

  const group = <T,>(title: string, items: T[], idOf: (item: T) => string, set: Set<string>,
    setSet: (next: Set<string>) => void, render: (item: T) => ReactNode) => (
    <fieldset className="pickset">
      <legend className="row" style={{ justifyContent: 'space-between', width: '100%', gap: 8 }}>
        <span>{title} · {set.size}/{items.length}</span>
        {items.length > 0 && (
          <button type="button" className="btn btn--sm btn--quiet"
            onClick={() => setSet(set.size === items.length ? new Set() : new Set(items.map(idOf)))}>
            {set.size === items.length ? 'Clear' : 'Select all'}
          </button>
        )}
      </legend>
      {items.length === 0 ? (
        <p className="faint" style={{ margin: 0 }}>None waiting.</p>
      ) : items.map((item) => (
        <label key={idOf(item)} className={`pick${set.has(idOf(item)) ? ' is-on' : ''}`}>
          <input type="checkbox" checked={set.has(idOf(item))} onChange={() => setSet(toggle(set, idOf(item)))} />
          <span className="pick__body">{render(item)}</span>
        </label>
      ))}
    </fieldset>
  );

  return (
    <Modal title="Ship them together" onClose={onClose}>
      <div className="stack">
        {lots?.length !== 0 && <fieldset className="pickset">
          <legend>Choose a lot</legend>
          {lotsFailed ? <LoadFailed what="your lots" onRetry={loadLots} /> : lots === null ? (
            <SkelRows n={2} />
          ) : (
            <>
              {lots.map(({ lot }) => (
                <label key={lot.id} className={`pick${lotId === lot.id ? ' is-on' : ''}`}>
                  <input type="radio" name="ship-lot" checked={lotId === lot.id} onChange={() => setLotId(lot.id)} />
                  <LotPickBody lot={lot} />
                </label>
              ))}
            </>
          )}
        </fieldset>}

        {picked && pickedClosed && (
          <ClosedLotNotice lotId={picked.id} moved={lotHasMoved(picked)} onReopened={reopened} />
        )}

        <NewLotButton disabled={busy || count === 0} onClick={() => setCreating(true)}
          note={count === 0 ? 'Tick something below to ship first' : 'Set it up next; what you tick below goes in once it is saved'} />

        {group('Active orders', orders, (row) => row.id, orderIds, setOrderIds, (row) => (
          <>
            <span className="pick__name">{row.itemName}{row.quantity > 1 ? ` × ${row.quantity}` : ''}</span>
            <span className="faint" style={{ fontSize: 'var(--t-xs)' }}>
              {row.buyer.name} · {formatMoney(row.totalMinor, row.currency)} · {timeAgo(row.createdAt)}
            </span>
          </>
        ))}

        {error && <ErrorNotice message={error} />}
        {(lots === null || lots.length > 0) && (
          <button type="button" className="btn btn--block" disabled={busy || !picked || count === 0 || pickedClosed}
            onClick={() => picked && void fill(picked)}>
            {busy ? 'Filing…'
              : !picked ? 'Pick a lot first'
                : pickedClosed ? 'Lot is closed'
                : count === 0 ? 'Tick something to ship'
                  : `Put ${count === 1 ? '1 item' : `${count} items`} in ${lotLabel(picked)}`}
          </button>
        )}
      </div>
    </Modal>
  );
}

/**
 * Consignments: opening them, filling them, and watching them move.
 *
 * These were two screens - "Manage lots" out on its own page, and a tracking
 * board in here - asking the database for the same rows twice and disagreeing
 * about what a lot card looks like. A lot is one object with one lifecycle;
 * splitting "administer it" from "watch it" put a trip out of the tab between a
 * seller and the thing they were already looking at.
 */
export function Lots({ store, spotlightNew = false }: { store: StoreAccess; spotlightNew?: boolean }) {
  const base = useShopBase();
  const [data, setData] = useState<LotsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  /*
   * Which lot is open lives in the URL, like the tab does, so a lot is a place
   * that can be linked to. An order's timeline sends its seller straight here
   * to move the lot on, and "go to Track, find the lot, open it" is not a
   * thing anybody should be told to do from a screen that knows which lot.
   */
  const [params, setParams] = useSearchParams();
  const openId = params.get('lot');
  /** An order sent here from Orders to be filed into the lot about to be opened. */
  const fileOrder = params.get('file');
  /* Back from writing a route for a new lot: the form opens again, as it was left. */
  const location = useLocation();
  const [creating, setCreating] = useState(() => Boolean(fileOrder) || lotDraftWaitingAt(`${location.pathname}${location.search}`));
  const [notice, setNotice] = useState<string | null>(null);

  /* The lot is open; put the order that asked for it inside, and take the
     seller back to that order on the Orders screen. */
  async function created(lot: Lot) {
    setCreating(false);
    if (!fileOrder) {
      void load();
      return;
    }
    /* A whole pre-order can come along: its orders, comma-separated. */
    const ids = fileOrder.split(',').filter(Boolean);
    try {
      for (const id of ids) await api.assignOrderToLot(id, { lotId: lot.id });
      navigate(`${base}?tab=payments`, { replace: true, state: { focusOrder: ids[0] } });
    } catch (err) {
      dropFileOrder();
      // Read first: a reload clears the error, and this one has to stay up.
      await load();
      setError(err instanceof ApiRequestError
        ? `The lot is open, but the order was not filed into it: ${err.message}`
        : 'The lot is open, but the order was not filed into it.');
    }
  }
  const dropFileOrder = () =>
    setParams((current) => {
      const copy = new URLSearchParams(current);
      copy.delete('file');
      return copy;
    }, { replace: true });
  const setOpenId = (next: string | null) =>
    setParams((current) => {
      const copy = new URLSearchParams(current);
      if (next) copy.set('lot', next);
      else copy.delete('lot');
      copy.delete('view');
      copy.delete('focus');
      return copy;
    }, { replace: true });

  /** Delivered is done; everything else is still being worked. */
  const [statusFilter, setStatusFilter] = useState<'active' | 'completed'>('active');

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await api.myLots(store.isOwner ? undefined : store.ownerId));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load your lots.');
    }
  }, [store.ownerId, store.isOwner]);

  useEffect(() => {
    void load();
  }, [load]);

  /* Everything not in a lot yet - active orders and active import listings -
     on one page, opened from the Sell-home tile and the waiting note. */
  const openUnlotted = () =>
    setParams((current) => {
      const copy = new URLSearchParams(current);
      copy.set('view', 'unlotted');
      return copy;
    }, { replace: true });
  const closeUnlotted = () =>
    setParams((current) => {
      const copy = new URLSearchParams(current);
      copy.delete('view');
      return copy;
    }, { replace: true });

  if (!openId && params.get('view') === 'unlotted') {
    return (
      <Unlotted store={store} onBack={() => { closeUnlotted(); void load(); }} />
    );
  }

  if (openId) {
    return (
      <>
      {notice && <p className="notice notice--ok" role="status">{notice}</p>}
      <Later>
        <LotDetail lotId={openId} storeId={store.isOwner ? undefined : store.ownerId} onBack={() => { setNotice(null); setOpenId(null); void load(); }}
          customers={({ onChanged, onTracking, onCrew }) => (
            <Orders store={store} lotId={openId} onChanged={onChanged} onTracking={onTracking} onCrew={onCrew} />
          )} />
      </Later>
      </>
    );
  }

  if (error && !data) return <ErrorNotice message={error} />;
  if (!data) {
    // The lot list as it will be: New lot, the two shelves, the lot cards.
    return (
      <div className="stack">
        <SkelBlock w={120} h={40} r={12} />
        <SkelBlock h={46} r={14} />
        <SkelCards n={2} h={150} chips={3} />
      </div>
    );
  }

  /* Closed or fully delivered, and no buyer still to say their parcel arrived.
     A lot the seller marked delivered stays Active until every buyer in it
     confirmed (or their window to say so closed). */
  const lotCompleted = (entry: LotSummary) => lotIsDone(entry.lot) && !(entry.awaitingBuyers && entry.awaitingBuyers > 0);
  const filtered = data.lots.filter((entry) =>
    statusFilter === 'completed' ? lotCompleted(entry) : !lotCompleted(entry));

  return (
    <div className="stack">
      {error && <ErrorNotice message={error} />}
      {creating ? (
        <Later>
          <NewLotForm
            storeId={store.isOwner ? undefined : store.ownerId}
            onDone={(lot) => void created(lot)}
            onCancel={() => { setCreating(false); dropFileOrder(); }}
          />
        </Later>
      ) : (
        // Routes now live on their own Sell-home card, not beside this button.
        <span className="spotlight-row" style={{ justifySelf: 'start' }}>
          <NewLotButton fit onClick={() => setCreating(true)} note="Orders that ship together, tracked as one" />
          {spotlightNew && (
            <span className="spotlight-badge" aria-hidden="true">
              <Icon name="left" size={18} />
            </span>
          )}
        </span>
      )}

      {/* Orders sold, bound for a lot, and in none - the ones actually
          waiting on the seller. One tap takes them to that list. */}
      {data.awaitingOrders > 0 && (
        <div className="note-row">
          <div style={{ minWidth: 0 }}>
            <span className="card__title">
              {data.awaitingOrders === 1 ? '1 order is' : `${data.awaitingOrders} orders are`} waiting for a lot
            </span>
            <span className="faint">Their buyers see no shipment tracking until they are in one.</span>
          </div>
          <button type="button" className="btn btn--sm" onClick={openUnlotted}>
            See what is not in a lot
          </button>
        </div>
      )}

      {data.lots.length === 0 ? (
        <EmptyState icon="◲" title="No lots yet">
          A lot is one consignment. Open one for your next run, then file the items travelling in
          it — buyers never see the lot, only the tracking it produces.
        </EmptyState>
      ) : (
        <>
          <SegPill label="Lot status" value={statusFilter} onChange={setStatusFilter}
            options={(['active', 'completed'] as const).map((entry) => ({
              id: entry, label: entry === 'active' ? 'Active' : 'Completed',
              count: data.lots.filter((summary) => (lotCompleted(summary) ? 'completed' : 'active') === entry).length,
            }))} />

          {filtered.length === 0 ? (
            <p className="muted">No {statusFilter} lots.</p>
          ) : (
            <div className="lot-grid">
              {filtered.map((summary) => (
                <LotCard key={summary.lot.id} summary={summary} onOpen={() => setOpenId(summary.lot.id)} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/**
 * A lid colour per lot, stable across reloads and filtering.
 *
 * Hashed off the id rather than the list position, so a lot does not change
 * colour when another one above it leaves the filtered view.
 */
const CARTON_HUES = ['violet', 'coral', 'aqua', 'blue', 'pink', 'lime'] as const;
function hueOf(id: string): (typeof CARTON_HUES)[number] {
  let sum = 0;
  for (let i = 0; i < id.length; i++) sum += id.charCodeAt(i);
  return CARTON_HUES[sum % CARTON_HUES.length]!;
}

/** A country as a card says it: its flag, or a question mark for one not set. */
function flagOf(country: string | null | undefined): string {
  return country ? countryFlag(country) : '?';
}

/** How long the lid takes to swing open before the lot itself is shown. */
const LID_OPEN_MS = 460;

/**
 * One consignment, drawn as the box it is: a coloured lid with a strip of
 * tape over a carton that says what is inside. Small enough for two on a
 * phone's row; the whole box opens the lot, lid first.
 */
function LotCard({ summary, onOpen }: {
  summary: LotSummary;
  onOpen: () => void;
}) {
  const { lot, tally } = summary;
  const hue = hueOf(lot.id);
  const phase = lotPhase(lot);
  const number = lotNo(lot.lotNumber) ?? lotNumberFrom(lot.id, lot.createdAt);
  /* How far the items have got: the furthest step any of them has passed, so a
     lot dispatched at the destination says so rather than "0/2 packed". Before
     anything is ticked it reads as packing, which is the first job. */
  const reached = furthestStep(tally);
  const stepTotal = reached?.total ?? summary.orderCount;
  const stepDone = reached?.done ?? 0;
  const share = stepTotal > 0 ? stepDone / stepTotal : 0;
  const stepWord = CHECKPOINT_CARD_WORDS[reached?.checkpoint ?? 'packed'];
  const stepLine = reached && stepDone === stepTotal
    ? `All ${stepWord}`
    : `${stepDone}/${stepTotal} ${stepWord}`;
  const [opening, setOpening] = useState(false);

  function open() {
    if (opening) return;
    const still = typeof window !== 'undefined'
      && reducedMotion();
    if (still) { onOpen(); return; }
    setOpening(true);
    window.setTimeout(onOpen, LID_OPEN_MS);
  }

  return (
    <article role="button" tabIndex={0} title={`Open ${lotTagOf(lot.name)}`}
      className={`lotbox lotbox--${hue}${opening ? ' is-opening' : ''}`}
      onClick={open}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); }
      }}>
      <span className="lotbox__glow" aria-hidden="true" />
      <span className="lotbox__lid" aria-hidden="true">
        <span className="lotbox__tape" />
      </span>
      <div className="lotbox__body">
        <span className="lotbox__name">{lotTagOf(lot.name)}</span>
        {/* The lot's code is for the crew's labels; the card says only the
            lane, with where the lot stands on the right of the same row. */}
        <span className="lotbox__meta" title={`LOT ${number}`}>
          {(lot.originCountry || lot.destinationCountry) && (
            <span className="lotbox__lane">
              {flagOf(lot.originCountry)} → {flagOf(lot.destinationCountry)}
            </span>
          )}
          <LotPhaseBadge phase={phase} />
        </span>
        {/* What is in it, as three small blocks. */}
        <span className="lotbox__stats">
          <span className="lotbox__stat"><b>{summary.orderCount}</b>{summary.orderCount === 1 ? 'order' : 'orders'}</span>
          <span className="lotbox__stat"><b>{summary.unitCount}</b>{summary.unitCount === 1 ? 'item' : 'items'}</span>
          <span className="lotbox__stat"><b>{tally.customers}</b>{tally.customers === 1 ? 'buyer' : 'buyers'}</span>
        </span>
        {summary.valueMinor > 0 && <b className="lotbox__value">{formatMoney(summary.valueMinor)}</b>}
        {summary.orderCount > 0 && (
          <>
            <span className="lotbox__bar" aria-hidden="true">
              <span style={{ width: `${share * 100}%` }} />
            </span>
            <span className="lotbox__packed">{stepLine}</span>
          </>
        )}
        {lotIsDone(lot) && (summary.awaitingBuyers ?? 0) > 0 && (
          <span className="lotbox__waiting">
            📬 Waiting on {summary.awaitingBuyers} {summary.awaitingBuyers === 1 ? 'buyer' : 'buyers'} to confirm
            {(summary.awaitingOrders ?? 0) > 1 ? ` ${summary.awaitingOrders} orders arrived` : ' it arrived'}
          </span>
        )}
      </div>
    </article>
  );
}
