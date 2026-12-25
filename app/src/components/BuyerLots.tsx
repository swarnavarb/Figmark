import type { OrderStatus } from '@shared/enums';
import { isStopped } from '@shared/orders';
import { lotNo, lotTag } from '@shared/routes';
import { daysLeftRange } from '@shared/step-days';
import { DaysChip, useShopDays } from './StepDays';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { countryFlag } from '@shared/countries';
import { LOT_PHASES, LOT_PHASE_HINTS, LOT_PHASE_LABELS, lotTakesOrders, type LotBuyerPhase } from '@shared/fulfilment';
import type { ItemGroup } from '../api';
import { formatMoney } from '../format';
import { buyerStatus, type StatusFacts } from './OrderStatus';
import { Modal, Thumb } from './ui';
import '../styles/PurchasesPage.css';
import { reducedMotion } from '../motion';

/**
 * The buyer's side of a lot: the same box the seller packs, seen from the
 * other end of its journey.
 *
 * A lot is one shared parcel crossing an ocean, and the waiting is most of
 * what buying into one is. So the screens here are about the box - where it
 * is, who else is in it, what of yours is inside - and keep the money plain
 * and to one line unless something is owed.
 */
export type BuyerItem = ItemGroup['items'][number];

const PHASE_STOP: Record<LotBuyerPhase, { icon: string; short: string }> = {
  filling: { icon: '📥', short: 'Filling' },
  reopened: { icon: '🔓', short: 'Reopened' },
  closed: { icon: '📦', short: 'Closed' },
  in_transit: { icon: '🚚', short: 'In transit' },
  received: { icon: '🏁', short: 'Received' },
  cancelled: { icon: '✖', short: 'Called off' },
};

/** The four stops a lot passes, with the box sitting on the one it is at. */
export function PhaseTrack({ phase, size = 'sm' }: { phase: LotBuyerPhase; size?: 'sm' | 'lg' }) {
  // Reopened sits on the first stop again, named for what happened.
  const at = LOT_PHASES.indexOf(phase === 'reopened' ? 'filling' : phase);
  const here = (stop: LotBuyerPhase) => (stop === 'filling' && phase === 'reopened' ? 'reopened' : stop);
  return (
    <ol className={`ptrack ptrack--${size}`} aria-label={`Lot status: ${LOT_PHASE_LABELS[phase]}`}>
      {LOT_PHASES.map((stop, index) => (
        <li key={stop} className={`ptrack__stop${index < at ? ' is-done' : ''}${index === at ? ' is-here' : ''}`}
          aria-current={index === at ? 'step' : undefined}>
          <span className="ptrack__dot" aria-hidden="true">{index === at ? PHASE_STOP[here(stop)].icon : index < at ? '✓' : ''}</span>
          <span className="ptrack__label">{PHASE_STOP[here(stop)].short}</span>
        </li>
      ))}
    </ol>
  );
}

/** The money on one item, said in the fewest words: paid, or what is due. */
export function PayChip({ item }: { item: BuyerItem }) {
  if (item.closure) {
    return <span className="paychip paychip--info">🔒 Closed · {formatMoney(item.closure.owedMinor, item.currency)} unpaid</span>;
  }
  if (item.managerClosure) {
    return <span className="paychip paychip--info">🔒 Closed{item.outstandingMinor > 0 ? ` · ${formatMoney(item.outstandingMinor, item.currency)} unpaid` : ''}</span>;
  }
  // Paid and waiting on the seller to see the money arrive: nothing is due
  // from the buyer, so it must not read as owed.
  if (item.paymentStatus === 'claimed') return <span className="paychip paychip--info">⏳ Paid · seller confirming</span>;
  if (item.outstandingMinor > 0) {
    return <span className="paychip paychip--due">💳 {formatMoney(item.outstandingMinor, item.currency)} {item.shippingOwedMinor ? 'shipping due' : 'due'}</span>;
  }
  if (item.paymentHeld) return <span className="paychip paychip--ok">🛡️ Paid · protected</span>;
  return <span className="paychip paychip--ok">✓ Paid</span>;
}

/** The facts the status line is read from, off one purchase. */
export function factsOf(item: BuyerItem): StatusFacts {
  return {
    placed: item.placed,
    status: item.status,
    paymentStatus: item.paymentStatus,
    accepted: item.accepted,
    canPay: item.canPay,
    claimDenied: item.claimDenied,
    outstandingMinor: item.outstandingMinor,
    shippingOwedMinor: item.shippingOwedMinor,
    shippingToComeMinor: item.shippingToComeMinor,
    currency: item.currency,
    dispatched: item.status === 'shipped' || Boolean(item.checkpoints.dispatched),
    shipment: item.shipment,
    receivedAt: item.receivedAt,
    inHand: item.inHand,
    disputed: item.disputed,
    closure: item.closure,
    managerClosure: item.managerClosure ?? null,
  };
}

/** The things one order carries: its pieces, a set's contents, times quantity. */
export function piecesOf(item: BuyerItem): number {
  return Math.max(1, item.pieceCount ?? item.quantity ?? 1);
}

/** "2 items" - how many things one order carries. */
export function piecesWords(item: BuyerItem): string {
  const count = piecesOf(item);
  return `${count} ${count === 1 ? 'item' : 'items'}`;
}

/** "2 orders · 7 items of yours": orders, and the things they come to. */
export function yoursWords(items: readonly BuyerItem[]): { orders: number; pieces: number; text: string } {
  const orders = items.length;
  const pieces = items.reduce((total, item) => total + piecesOf(item), 0);
  return {
    orders,
    pieces,
    text: `${orders} ${orders === 1 ? 'order' : 'orders'} · ${pieces} ${pieces === 1 ? 'item' : 'items'} of yours`,
  };
}

/** What the buyer still has to pay on one item: nothing while a payment they sent awaits the seller. */
export function dueOf(item: Pick<BuyerItem, 'outstandingMinor' | 'paymentStatus'>): number {
  return item.paymentStatus === 'claimed' ? 0 : item.outstandingMinor;
}

function due(items: readonly BuyerItem[]): number {
  return items.reduce((sum, item) => sum + dueOf(item), 0);
}

/** A lot as a lane of two flags, or nothing when the shop never said. */
export function laneFlags(lot: NonNullable<ItemGroup['lot']>): string | null {
  if (!lot.originCountry && !lot.destinationCountry) return null;
  return `${countryFlag(lot.originCountry) || '?'} → ${countryFlag(lot.destinationCountry) || '?'}`;
}

const HUES = ['violet', 'coral', 'aqua', 'blue', 'pink', 'lime'] as const;
export function hueOfLot(id: string) {
  let sum = 0;
  for (let i = 0; i < id.length; i++) sum += id.charCodeAt(i);
  return HUES[sum % HUES.length]!;
}

/** How long the lid takes to swing open before what is inside is shown. */
const LID_OPEN_MS = 460;

/**
 * One lot the buyer has something in, as a box: their items peeking over the
 * rim, the lot's name, where it is, and - only when something is owed - the
 * money. Tapping it swings the lid open and shows what is inside.
 */
export function BuyerLotBox({ group, onOpen }: { group: ItemGroup; onOpen: () => void }) {
  const lot = group.lot!;
  const [opening, setOpening] = useState(false);
  const owed = due(group.items);
  const lane = laneFlags(lot);
  const others = Math.max(0, lot.people - 1);

  function open() {
    if (opening) return;
    if (reducedMotion()) { onOpen(); return; }
    setOpening(true);
    window.setTimeout(() => { setOpening(false); onOpen(); }, LID_OPEN_MS);
  }

  return (
    <article role="button" tabIndex={0} aria-label={`Look inside ${lotTag(lot.name)}`}
      className={`lotbox lotbox--buyer lotbox--${hueOfLot(lot.id)}${opening ? ' is-opening' : ''}`}
      onClick={open}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); }
      }}>
      {/* What of theirs is inside, peeking over the rim. */}
      <span className="lotbox__peek" aria-hidden="true">
        {group.items.slice(0, 3).map((item) => (
          <Thumb key={item.id} seed={item.id} label={item.itemName}
            photo={item.photo ? { url: item.photo } : null} className="lotbox__peekitem" />
        ))}
      </span>
      <span className="lotbox__glow" aria-hidden="true" />
      <span className="lotbox__lid" aria-hidden="true"><span className="lotbox__tape" /></span>
      <div className="lotbox__body">
        <span className="lotbox__name">{lotTag(lot.name)}</span>
        <span className="lotbox__meta">
          <span className="lotname__no">LOT {lotNo(lot.number)}</span>
          {lane && <span className="lotbox__lane">{lane}</span>}
        </span>
        <span className="lotbox__store">from {group.sellerName}</span>
        <PhaseTrack phase={lot.phase} />
        <span className="lotbox__count">
          {yoursWords(group.items).text}
          {others > 0 ? ` · ${others} ${others === 1 ? 'other' : 'others'} in it` : ''}
        </span>
        {owed > 0 && <span className="paychip paychip--due">💳 {formatMoney(owed, group.items[0]?.currency)} due</span>}
        {group.items.some((item) => item.canConfirm) && <span className="paychip paychip--ok">📬 Arrived? Confirm it inside</span>}
      </div>
    </article>
  );
}

/**
 * What is inside, without leaving the list: each of the buyer's items with
 * its money and where it stands, and the way into the whole lot.
 */
export function LotPeek({ group, onClose, onPayMore }: {
  group: ItemGroup;
  onClose: () => void;
  onPayMore?: () => void;
}) {
  const lot = group.lot!;
  const owing = group.items.some((item) => item.canPayMore);
  const shopDays = useShopDays(group.sellerId);
  return (
    <Modal title={`📦 ${lotTag(lot.name)}`} onClose={onClose}>
      <div className="stack peek">
        <div className="peek__head">
          <span className="lotname__no">LOT {lotNo(lot.number)}</span>
          <span className="faint">from {group.sellerName}{laneFlags(lot) ? ` · ${laneFlags(lot)}` : ''}</span>
        </div>
        <PhaseTrack phase={lot.phase} />
        <p className="peek__hint">{LOT_PHASE_HINTS[lot.phase]}</p>
        {(() => {
          /* How long each step usually takes, measured by the system, added
             up from where the lot is: a rough arrival, never a promise. */
          if (lotTakesOrders(lot.phase)) return null;
          const left = daysLeftRange(lot.steps, lot.lotStep, shopDays?.steps);
          return left !== null && left.high > 0
            ? <p className="peek__eta"><DaysChip range={{ ...left, low: Math.max(1, left.low) }} lead="About" /> more</p>
            : null;
        })()}

        <span className="peek__title">Inside, yours</span>
        <ul className="peek__items">
          {group.items.map((item) => {
            const line = buyerStatus(factsOf(item));
            return (
              <li key={item.id} className="peek__item">
                <Thumb seed={item.id} label={item.itemName} photo={item.photo ? { url: item.photo } : null} />
                <span className="peek__body">
                  <b>{item.itemName}{item.quantity > 1 ? ` ×${item.quantity}` : ''}</b>
                  <span className="peek__status">{piecesWords(item)} · {line.icon} {line.title}</span>
                  <PayChip item={item} />
                </span>
                {item.canPay
                  ? <Link to={`/order/${item.id}`} className="btn btn--sm">Pay</Link>
                  : <Link to={`/order/${item.id}`} className="peek__go" aria-label={`Open ${item.itemName}`}>›</Link>}
              </li>
            );
          })}
        </ul>

        <Link to={`/purchases/lot/${encodeURIComponent(lot.id)}`} className="btn btn--lg btn--block">
          Open the lot →
        </Link>
        {owing && onPayMore && (
          <button type="button" className="btn btn--ghost btn--block" onClick={onPayMore}>💳 Pay more</button>
        )}
      </div>
    </Modal>
  );
}

/** One item outside any box: on a shelf, or waiting for a lot to be opened. */
export function ItemRow({ item, note, seller }: { item: BuyerItem; note?: string; seller?: string }) {
  const line = buyerStatus(factsOf(item));
  // Name who the money went to, when we know: "Payment sent to Axis Twelve".
  const title = seller && line.title === 'Payment sent' ? `Payment sent to ${seller}` : line.title;
  return (
    <Link to={`/order/${item.id}`} className={`irow irow--${line.tone}`}>
      <Thumb seed={item.id} label={item.itemName} photo={item.photo ? { url: item.photo } : null} />
      <span className="irow__body">
        <b>{item.itemName}{item.quantity > 1 ? ` ×${item.quantity}` : ''}</b>
        <span className="irow__status">{line.icon} {title}</span>
        {note && <span className="irow__note">{note}</span>}
        <PayChip item={item} />
      </span>
      <span className="irow__go" aria-hidden="true">›</span>
    </Link>
  );
}

/**
 * An in-hand item's own little journey - it never rides a lot, so it gets
 * three stops of its own instead of a box.
 */
export function ShelfTrack({ item }: { item: BuyerItem }) {
  // Called off: there is nothing on its way to track.
  if (isStopped(item.status as OrderStatus)) return null;
  const stops = [
    { key: 'ready', label: 'Packing', done: true },
    { key: 'sent', label: 'Sent', done: item.status === 'shipped' || Boolean(item.checkpoints.dispatched) || item.status === 'delivered' },
    { key: 'here', label: 'With you', done: item.status === 'delivered' },
  ];
  const at = stops.map((stop) => stop.done).lastIndexOf(true);
  return (
    <ol className="ptrack ptrack--sm ptrack--shelf" aria-label="Where it is">
      {stops.map((stop, index) => (
        <li key={stop.key} className={`ptrack__stop${index < at ? ' is-done' : ''}${index === at ? ' is-here' : ''}`}>
          <span className="ptrack__dot" aria-hidden="true">{index === at ? ['🏠', '🚚', '🎁'][index] : index < at ? '✓' : ''}</span>
          <span className="ptrack__label">{stop.label}</span>
        </li>
      ))}
    </ol>
  );
}
