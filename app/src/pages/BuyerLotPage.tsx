import { useCallback, useEffect, useState } from 'react';
import { SkelRows } from '../components/PageSkeletons';
import { Link, useParams } from 'react-router-dom';
import { BackLink } from '../components/ScrollManager';
import { LOT_PHASE_HINTS, kindOf } from '@shared/fulfilment';
import { WAITING_FOR_LOT, itemLeaveIndex, lotNo, lotTag, renderStepText, type RouteStep } from '@shared/routes';
import { TrackHero, endedOf, stepEmoji, withLastMile } from '../components/OrderTrack';
import { ApiRequestError, api, type ItemGroup, type OrderTracking } from '../api';
import { MoneyBar } from '../components/Buy';
import { PayChip, PhaseTrack, factsOf, hueOfLot, laneFlags, piecesWords, yoursWords, type BuyerItem } from '../components/BuyerLots';
import { Ladder } from '../components/Ladder';
import { LotPhaseBadge } from '../components/LotName';
import { buyerStatus, ShipmentChip } from '../components/OrderStatus';
import { ErrorNotice, Thumb, PageError } from '../components/ui';
import { formatDate } from '../format';
import { PayMore } from './PurchasesPage';
import { PageLoading } from '../components/Feedback';
import '../styles/BuyerLotPage.css';
import { useShopDays } from '../components/StepDays';

/**
 * One lot, from inside: everything a buyer in it could want to know, and
 * each of their items' own journey.
 *
 * The box first - its name, where it is on its four stops, who else is in
 * it - then the route it travels, then what of theirs is inside. Each item
 * opens onto its own timeline, because an item can be somewhere its lot is
 * not: received at the warehouse before the lot sails, or sent out on its
 * own once the lot has landed.
 */
export function BuyerLotPage() {
  const { lotId = '' } = useParams();
  const [group, setGroup] = useState<ItemGroup | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);

  const load = useCallback(async () => {
    try {
      const found = (await api.myItems()).groups.find((row) => row.lot?.id === lotId) ?? null;
      setGroup(found ? { ...found, items: found.items.filter((item) => item.placed) } : null);
      setMissing(!found);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load this lot.');
    }
  }, [lotId]);
  useEffect(() => { void load(); }, [load]);

  const shopDays = useShopDays(group?.sellerId ?? null);
  if (error) return <PageError message={error} />;
  if (missing) {
    return (
      <main className="page">
        <BackLink to="/purchases" title="Lot" />
        <p className="muted">You have nothing in this lot.</p>
      </main>
    );
  }
  if (!group || !group.lot) return <PageLoading label="Opening the box" />;

  const lot = group.lot;
  const vars = { origin: lot.originCountry, destination: lot.destinationCountry };
  const owing = group.items.some((item) => item.canPayMore);
  const sum = (key: 'totalMinor' | 'paidMinor' | 'outstandingMinor' | 'creditMinor') =>
    group.items.reduce((total, item) => total + item[key], 0);
  const others = Math.max(0, lot.people - 1);
  /** Orders, and the things in them: five of one figure is five items, a two-figure order two. */
  const mine = yoursWords(group.items);
  const now = lot.steps[lot.lotStep];

  return (
    <main className="page blot">
      <BackLink to="/purchases">Your lot</BackLink>

      {/* The box, open: the lid tipped back, and the lot's name on its front. */}
      <header className={`blot__hero lotbox--${hueOfLot(lot.id)}`}>
        <span className="blot__lid" aria-hidden="true"><span className="lotbox__tape" /></span>
        <div className="blot__front">
          <h1 className="blot__name">{lotTag(lot.name)}</h1>
          <div className="blot__ids">
            <span className="lotname__no">LOT {lotNo(lot.number)}</span>
            {laneFlags(lot) && <span>{laneFlags(lot)}</span>}
            <span>from {group.sellerHandle
              ? <Link to={`/${group.sellerHandle}`}>{group.sellerName}</Link>
              : group.sellerName}</span>
          </div>
          {/* The phase, and how much of the lot is theirs at the far end. */}
          <div className="blot__phase">
            <LotPhaseBadge phase={lot.phase} />
            <span className="blot__mine">
              <b>{mine.orders}</b> {mine.orders === 1 ? 'order' : 'orders'} · <b>{mine.pieces}</b> {mine.pieces === 1 ? 'item' : 'items'} of yours
            </span>
          </div>
          <p className="blot__hint">{LOT_PHASE_HINTS[lot.phase]}</p>
          <PhaseTrack phase={lot.phase} size="lg" />
          {(others > 0 || lot.estimatedDispatchAt || lot.trackingReference) && (
            <div className="blot__facts">
              {others > 0 && <span><b>{others}</b> {others === 1 ? 'other buyer' : 'other buyers'}</span>}
              {lot.estimatedDispatchAt && <span>Leaves around <b>{formatDate(lot.estimatedDispatchAt)}</b></span>}
              {lot.trackingReference && <span>Tracking <b>{lot.trackingReference}</b></span>}
            </div>
          )}
        </div>
      </header>

      <section className="stack">
        <div className="row row--between">
          <h2 className="blot__h">The lot's journey</h2>
          <span className="faint">{lot.routeName}</span>
        </div>
        <LotJourney items={group.items} days={shopDays?.steps} fallback={{ steps: lot.steps, current: lot.lotStep, vars, now }} />
      </section>

      <section className="stack">
        <h2 className="blot__h">Yours, inside</h2>
        {group.items.map((item) => <InsideItem key={item.id} item={item} steps={lot.steps} vars={vars} />)}
      </section>

      <section className="card card--pad stack">
        <h2 className="blot__h">Money</h2>
        <MoneyBar totalMinor={sum('totalMinor')} paidMinor={sum('paidMinor')}
          outstandingMinor={sum('outstandingMinor')} creditMinor={sum('creditMinor')}
          currency={group.items[0]?.currency} />
        {owing && (
          <button type="button" className="btn btn--lg btn--block" onClick={() => setPaying(true)}>💳 Pay more</button>
        )}
      </section>

      {paying && (
        <PayMore group={group} onClose={() => setPaying(false)}
          onPaid={async () => { setPaying(false); await load(); }} />
      )}
    </main>
  );
}

/**
 * The lot's journey as the buyer's order page draws it: the hero with where
 * it is now and how far along, then the dated timeline with what the shop
 * said along the way - read-only, one journey, whoever is pushing it.
 *
 * Drawn from the buyer's own item in the lot, since an item can be ahead of
 * its lot (at the warehouse, waiting for the lot to move). With several
 * items, the per-item notes and payments stay on each item's own timeline
 * below; this one keeps only the steps and the lot changes they share.
 */
function LotJourney({ items, days, fallback }: {
  items: BuyerItem[];
  days: Parameters<typeof Ladder>[0]['days'];
  fallback: {
    steps: RouteStep[];
    current: number;
    vars: { origin?: string | null; destination?: string | null };
    now: RouteStep | undefined;
  };
}) {
  const first = items[0]?.id ?? null;
  const [track, setTrack] = useState<OrderTracking | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!first) return;
    let cancelled = false;
    setTrack(null);
    setFailed(false);
    api.orderTracking(first)
      .then((found) => { if (!cancelled) setTrack(found); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [first]);

  const route = track?.route ?? null;
  if (!route) {
    if (!failed && first) return <div className="card card--pad"><SkelRows n={4} /></div>;
    // Nothing of the item's to draw from: the lot's own ladder, undated.
    return (
      <div className="card card--pad stack">
        {fallback.now && <p className="blot__now">Now: <b>{renderStepText(fallback.now.name, fallback.vars)}</b></p>}
        <Ladder steps={fallback.steps} current={fallback.current} vars={fallback.vars} days={days} />
      </div>
    );
  }

  const order = track!.order;
  const places = { origin: route.originCountry, destination: route.destinationCountry };
  const ended = endedOf(order);
  const leaveAt = itemLeaveIndex(route);
  const lotTrack = withLastMile(route.steps);
  const lotAt = lotTrack.at(route.currentStep);
  const lotLock = Math.min(leaveAt !== undefined ? lotTrack.at(leaveAt) : lotTrack.steps.length,
    lotTrack.steps.findIndex((step) => step.trigger === 'dispatched'));
  const history = items.length > 1
    ? order.stageHistory.filter((event) => kindOf(event) !== 'note')
    : order.stageHistory;
  const at = lotTrack.steps[lotAt];

  return (
    <TrackHero icon={ended ? '🚫' : route.waitingForLot ? '⏳' : at ? stepEmoji(at, lotAt) : '🚢'}
      now={ended?.label ?? (route.waitingForLot ? 'Waiting for the lot to move' : (at ? renderStepText(at.name, places) : 'On its way'))}
      done={lotAt + 1} total={lotTrack.steps.length}>
      <div className="trk__ladder">
        <Ladder brief vars={places} steps={lotTrack.steps} current={lotAt}
          history={history} days={days} ended={ended}
          lockFrom={lotLock >= 0 ? lotLock : undefined}
          waitingFor={route.waitingForLot ? WAITING_FOR_LOT : null} />
      </div>
    </TrackHero>
  );
}

/**
 * One of the buyer's items in the lot: what it is, its money, where it
 * stands - and, opened, its own timeline with everything the shop said
 * along the way.
 */
function InsideItem({ item, steps, vars }: {
  item: BuyerItem;
  steps: RouteStep[];
  vars: { origin?: string | null; destination?: string | null };
}) {
  const [open, setOpen] = useState(false);
  const [track, setTrack] = useState<OrderTracking | null>(null);
  const shopDays = useShopDays(track?.order.sellerId ?? null);
  const [error, setError] = useState<string | null>(null);
  const line = buyerStatus(factsOf(item));
  const at = item.stepAt ?? 0;

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !track) {
      try {
        setTrack(await api.orderTracking(item.id));
      } catch (err) {
        setError(err instanceof ApiRequestError ? err.message : 'Could not load its tracking.');
      }
    }
  }

  return (
    <article className={`inside${open ? ' is-open' : ''}`}>
      <div className="inside__main">
        <Thumb seed={item.id} label={item.itemName} photo={item.photo ? { url: item.photo } : null} />
        <span className="inside__body">
          <b>{item.itemName}{item.quantity > 1 ? ` ×${item.quantity}` : ''}</b>
          <span className="inside__status">{piecesWords(item)} · {line.icon} {line.title}</span>
          <span className="inside__step">Step {at + 1} of {steps.length} · {renderStepText(steps[at]?.name ?? '', vars)}</span>
          <PayChip item={item} />
        </span>
      </div>
      {item.shipment && <ShipmentChip shipment={item.shipment} />}
      <div className="inside__acts">
        <button type="button" className="btn btn--ghost btn--sm" aria-expanded={open} onClick={() => void toggle()}>
          {open ? 'Hide its tracking' : 'Track this item'}
        </button>
        {item.canPay && <Link to={`/order/${item.id}`} className="btn btn--sm">Pay now</Link>}
        {item.canConfirm && <Link to={`/order/${item.id}`} className="btn btn--sm">It arrived</Link>}
        <Link to={`/order/${item.id}`} className="inside__link">Open order →</Link>
      </div>
      {open && (
        <div className="inside__track">
          {error && <ErrorNotice message={error} />}
          {!track && !error && <SkelRows n={4} />}
          {track?.route && (
            <Ladder steps={track.route.steps} current={track.route.currentStep}
              history={track.order.stageHistory} vars={vars} days={shopDays?.steps} />
          )}
        </div>
      )}
    </article>
  );
}
