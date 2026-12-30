import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { StoreAccess } from '@shared/stores';
import { ApiRequestError, api, type InsightsResponse, type PartyRef } from '../api';
import { formatMoney } from '../format';
import { PayoutsPanel } from '../components/Payouts';
import { Later } from './ShopParts';
import { onDemand } from '../onDemand';

/* The shop console. Money: payouts and the orders report. */

const SalesPanel = onDemand(() => import('./ShopData').then((module) => module.SalesPanel), 'part');

/* ── Analytics ──────────────────────────────────────────────────────────── */

/** The numbers worth checking, and nothing that cannot be acted on. */
/**
 * The shop's money: what is held and released, what is in flight, and the
 * orders report with its export.
 *
 * The all-time revenue, thirty-day bars and best sellers that used to lead
 * this screen are gone: they were a second, older copy of the figures above
 * the tab and of Overview, read from an endpoint that only ever answered for
 * the caller's own shop - so somebody helping run a shop saw their own
 * numbers under its name.
 */
export function MoneySection({ store }: { store: StoreAccess }) {
  const shop = store.isOwner ? undefined : store.ownerId;
  const [pro, setPro] = useState<InsightsResponse | null>(null);
  const [proError, setProError] = useState<string | null>(null);

  useEffect(() => {
    setPro(null);
    setProError(null);
    void api
      .insights(shop)
      .then(setPro)
      .catch((err: unknown) =>
        setProError(err instanceof ApiRequestError ? err.message : 'Could not load what is in flight.'));
  }, [shop]);

  return (
    <div className="stack">
      {store.permissions.includes('admin') && <PayoutsPanel storeId={shop} />}
      {proError && <p className="faint">{proError}</p>}
      {pro && <RunningShop data={pro} />}
      <Later><SalesPanel shop={shop} /></Later>
    </div>
  );
}

/* ── Running the shop ───────────────────────────────────────────────────── */

/** A customer's name, linking to their page when they have one. */
function Person({ who }: { who: PartyRef }) {
  return who.handle ? (
    <Link to={`/${who.handle}`} className="ins__who">{who.name}</Link>
  ) : (
    <span className="ins__who">{who.name}</span>
  );
}

/**
 * What is moving and who owes what - the day-to-day figures every shop needs,
 * so they stay free. The why and the who-to-chase live in Insights (Pro).
 */
function RunningShop({ data }: { data: InsightsResponse }) {
  const { headline, pending, toCollect } = data;
  const owed = toCollect.reduce((sum, row) => sum + row.outstandingMinor, 0);
  return (
    <>
      <div className="stats">
        <Stat
          label="In flight"
          value={String(headline.ordersInFlight)}
          note={`${headline.customers} customer${headline.customers === 1 ? '' : 's'} in all`}
        />
        <Stat
          label="Awaiting payment"
          value={formatMoney(headline.unpaidMinor)}
          note={
            headline.oldestWaitingDays > 0
              ? `oldest landed ${headline.oldestWaitingDays} days ago`
              : 'nothing landed and unpaid'
          }
        />
        <Stat label="To collect" value={formatMoney(owed)} note="on orders you accepted" />
      </div>

      {toCollect.length > 0 && (
        <div className="card card--pad stack">
          <div>
            <h2>To collect</h2>
            <span className="field__hint">Balances on orders you have accepted, by buyer. Largest first.</span>
          </div>
          {toCollect.map((row) => (
            <div key={row.who.handle ?? row.who.name} className="ins__row">
              <span style={{ minWidth: 0 }}>
                <Person who={row.who} />
                <span className="faint"> · {row.orders} order{row.orders === 1 ? '' : 's'}</span>
              </span>
              <span className="badge badge--warn">{formatMoney(row.outstandingMinor, row.currency)}</span>
            </div>
          ))}
        </div>
      )}

      {pending.length > 0 && (
        <div className="card card--pad stack">
          <div>
            <h2>Landed and not paid for</h2>
            <span className="field__hint">In India, waiting on money. Most owed first.</span>
          </div>
          {pending.map((row) => (
            <div key={row.buyerId} className="ins__row">
              <span style={{ minWidth: 0 }}>
                <Person who={row.who} />
                <span className="faint">
                  {' '}· {row.orders} order{row.orders === 1 ? '' : 's'} ·{' '}
                  {row.waitingDays === 0
                    ? 'landed today'
                    : `waiting ${row.waitingDays} day${row.waitingDays === 1 ? '' : 's'}`}
                </span>
              </span>
              <span className="badge badge--warn">{formatMoney(row.totalMinor)}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="stat">
      <div className="stat__label">{label}</div>
      <div className="stat__value">{value}</div>
      {note && <div className="stat__note">{note}</div>}
    </div>
  );
}
