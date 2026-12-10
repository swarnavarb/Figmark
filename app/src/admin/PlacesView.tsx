import { useEffect, useState } from 'react';
import { ApiRequestError, admin } from './api';
import type { PlacesView as Places } from '../api';
import { SkelRows } from '../components/PageSkeletons';
import { PlacesBreakdown } from '../components/Shipping';

/**
 * Where orders come from, across the marketplace: by state, city, locality
 * and PIN, from the delivery address each order carries.
 */
export function PlacesView() {
  const [days, setDays] = useState(90);
  const [data, setData] = useState<Places | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setData(null);
    setError(null);
    admin.places(days).then(setData).catch((err) => setError(err instanceof ApiRequestError ? err.message : 'Could not load.'));
  }, [days]);
  return (
    <section className="stack">
      <p className="muted" style={{ margin: 0 }}>
        Placed orders in the period, counted by the delivery address on each - cancelled and refunded orders left out.
      </p>
      <div className="places__tabs" role="group" aria-label="Period">
        {[7, 30, 90, 365].map((n) => (
          <button key={n} type="button" className={`chip${days === n ? ' is-on' : ''}`} aria-pressed={days === n} onClick={() => setDays(n)}>
            {n === 365 ? '1 year' : `${n} days`}
          </button>
        ))}
      </div>
      {error && <p className="notice notice--error">{error}</p>}
      {!data && !error && <SkelRows />}
      {data && (
        <>
          <div className="places__tiles">
            <div className="places__tile"><small>Orders</small><b>{data.total}</b></div>
            <div className="places__tile"><small>With an address</small><b>{data.withAddress}</b></div>
            <div className="places__tile"><small>Shops</small><b>{data.shops ?? 0}</b></div>
            <div className="places__tile"><small>Top state</small><b>{data.states[0]?.name ?? '—'}</b></div>
          </div>
          <div className="card card--pad">
            <PlacesBreakdown places={data} empty="No orders with a delivery address in this period." />
          </div>
        </>
      )}
    </section>
  );
}
