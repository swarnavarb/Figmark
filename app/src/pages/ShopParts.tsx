import { FileIntoLot as FileIntoLotDialog } from '../components/FileIntoLot';
import { Suspense, createContext, useContext, type ReactNode } from 'react';
import type { StoreAccess } from '@shared/stores';
import { type SaleRow } from '../api';
import { SkelCards } from '../components/PageSkeletons';

/* The shop console. What more than one of the shop console's sections uses. */


/** A part of the page whose code is still on its way: the loading mark in its place. */
export function Later({ children }: { children: ReactNode }) {
  return <Suspense fallback={<SkelCards n={2} />}>{children}</Suspense>;
}

/**
 * Where this shop's console lives: the Sell tab for the shop's owner, My
 * services for somebody who helps run it. Every link the console makes to
 * itself is built on this, so a manager moving between a lot and its orders
 * stays in the shop they opened rather than landing in their own.
 */
export const ShopBase = createContext('/shop');
export const useShopBase = () => useContext(ShopBase);

/** Delivered: the buyer confirmed it, or the seller ticked it delivered on the
 *  lot's own item list. The parcel's journey is over - but the order is not
 *  finished until the buyer has had their say (see isCompleted). */
export function isDelivered(row: SaleRow): boolean {
  return !isClosed(row) && (row.status === 'delivered' || Boolean(row.deliveredAt));
}

/** Completed: delivered, and the buyer said it arrived (or the window to say
 *  so closed, or the held money was settled). The seller's own Delivered tick
 *  alone keeps it Active, waiting on the buyer. */
export function isCompleted(row: SaleRow): boolean {
  return isDelivered(row) && row.buyerSettled !== false;
}

/** Called off for good - turned down, cancelled, or cancelled with the money sent back. */
export function isClosed(row: SaleRow): boolean {
  return row.status === 'rejected' || row.status === 'cancelled' || row.status === 'cancelled_reversed';
}

export type OrderState = 'active' | 'completed' | 'closed';

export function stateOf(row: SaleRow): OrderState {
  return isClosed(row) ? 'closed' : isCompleted(row) ? 'completed' : 'active';
}

/** Put orders in a lot, from the orders list: the shared picker. */
export function FileIntoLot({ rows, store, onClose, onDone }: {
  /** One order, or a whole group - a pre-order's buyers - going in together. */
  rows: readonly SaleRow[];
  store: StoreAccess;
  onClose: () => void;
  /** Handed what to tell the seller, now the order has left this list. */
  onDone: (said: string) => void;
}) {
  return <FileIntoLotDialog rows={rows} ownerId={store.isOwner ? undefined : store.ownerId} onClose={onClose} onDone={onDone} />;
}

/**
 * A full-width row of tabs sharing one track. `ext` is the row under it -
 * narrower, lighter and joined on, so it reads as the first row opened up.
 */
export function SegTabs<T extends string>({ label, value, onChange, tabs, ext = false }: {
  label: string;
  value: T;
  onChange: (next: T) => void;
  tabs: { id: T; label: ReactNode; count?: number; hot?: boolean }[];
  ext?: boolean;
}) {
  return (
    <div className={`segtabs${ext ? ' segtabs--ext' : ''}`} role="tablist" aria-label={label}>
      {tabs.map((tab) => (
        <button key={tab.id} type="button" role="tab" aria-selected={value === tab.id}
          className={`segtab${value === tab.id ? ' is-on' : ''}${tab.hot ? ' segtab--hot' : ''}`}
          onClick={() => onChange(tab.id)}>
          <span className="segtab__label">{tab.label}</span>
          {tab.count !== undefined && <span className="segtab__n">{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}
