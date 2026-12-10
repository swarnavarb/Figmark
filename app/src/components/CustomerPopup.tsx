import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { OrderShipTo } from '@shared/shipping';
import { VALUE_LABEL_NAMES } from '@shared/customers';
import { ApiRequestError, api, type CustomerPage } from '../api';
import { formatDate, formatMoney } from '../format';
import { Icon } from './Icon';
import { AddressText } from './Shipping';
import { Avatar, ErrorNotice, Modal } from './ui';

/**
 * A customer, as the shop sees them from an order: their history with this
 * shop, how they rate and are rated, where this order goes, and their profile.
 */
export function CustomerPopup({ buyerId, storeId, name, shipTo, onClose }: {
  buyerId: string;
  storeId: string;
  name: string;
  shipTo: OrderShipTo | null | undefined;
  onClose: () => void;
}) {
  const [data, setData] = useState<CustomerPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void api.customer(buyerId, storeId).then(setData)
      .catch((err: unknown) => setError(err instanceof ApiRequestError ? err.message : 'Could not load this customer.'));
  }, [buyerId, storeId]);

  const ratings = data?.reviews.aboutThem ?? [];
  const average = ratings.length ? ratings.reduce((sum, row) => sum + row.rating, 0) / ratings.length : null;
  const shopRatings = data?.reviews.aboutShop ?? [];
  const theirAverage = shopRatings.length ? shopRatings.reduce((sum, row) => sum + row.rating, 0) / shopRatings.length : null;

  return (
    <Modal title="Customer" onClose={onClose}>
      <div className="stack custpop">
        <header className="custpop__head">
          <Avatar name={data?.who.name ?? name} size={48} />
          <div className="custpop__who">
            <b>{data?.who.name ?? name}</b>
            <small className="muted">
              {data?.who.handle ? `@${data.who.handle}` : 'Buyer'}
              {data?.memberSince ? ` · on Figmark since ${formatDate(data.memberSince)}` : ''}
            </small>
            <span className="custpop__tags">
              {data?.label && <span className="badge">{VALUE_LABEL_NAMES[data.label].label}</span>}
              {data?.follows && <span className="badge badge--ok">Follows you</span>}
            </span>
          </div>
        </header>

        {error && <ErrorNotice message={error} />}
        {!data && !error && <p className="muted" aria-busy="true">Loading their history…</p>}

        {data && (
          <>
            <div className="custpop__figs">
              <div><small>Orders with you</small><b>{data.orders}</b></div>
              <div><small>Spent</small><b>{formatMoney(data.spentMinor)}</b></div>
              <div>
                <small>{average !== null ? 'Your rating' : 'Buyer trust'}</small>
                <b>{average !== null ? <><Icon name="star" size={13} /> {average.toFixed(1)}</> : data.trust ? `${Math.round(data.trust.score)}/100` : '—'}</b>
              </div>
            </div>
            <p className={`custpop__word is-${data.reliability.tone}`}>{data.reliability.word}</p>
            <ul className="custpop__facts">
              <li><b>{data.reliability.paidUp}</b> paid in full · <b>{data.reliability.cancelled}</b> called off · <b>{data.reliability.neverPaid}</b> never paid</li>
              {data.trust && <li>Buyer trust <b>{Math.round(data.trust.score)}/100</b> across <b>{data.trust.completed}</b> completed {data.trust.completed === 1 ? 'deal' : 'deals'} on Figmark</li>}
              {average !== null && <li>You rated them <b>{average.toFixed(1)}★</b> over {ratings.length} {ratings.length === 1 ? 'review' : 'reviews'}</li>}
              {theirAverage !== null && <li>They rated your shop <b>{theirAverage.toFixed(1)}★</b></li>}
              {data.owedMinor > 0 && <li className="custpop__owes">Owes you <b>{formatMoney(data.owedMinor)}</b></li>}
              {data.firstAt && <li>First order {formatDate(data.firstAt)}{data.lastAt && data.lastAt !== data.firstAt ? ` · last ${formatDate(data.lastAt)}` : ''}</li>}
            </ul>

            {data.history.length > 0 && (
              <section className="stack custpop__history">
                <h3>Past orders</h3>
                <ul>
                  {data.history.slice(0, 5).map((row) => (
                    <li key={row.orderId}>
                      <Link to={`/order/${encodeURIComponent(row.orderId)}`} onClick={onClose}>{row.itemName}</Link>
                      <span className="muted">{formatDate(row.placedAt)} · {formatMoney(row.totalMinor)} · {row.status.replace(/_/g, ' ')}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}

        <section className="stack custpop__addr">
          <h3>Delivery address</h3>
          {shipTo ? <AddressText address={shipTo} /> : <p className="muted" style={{ margin: 0 }}>No address on this order yet.</p>}
        </section>

        <div className="custpop__acts">
          {data?.who.handle && (
            <Link className="btn" to={`/${encodeURIComponent(data.who.handle)}`} onClick={onClose}>
              <Icon name="user" size={15} /> Visit profile
            </Link>
          )}
          {data?.who.handle && (
            <Link className="btn btn--quiet" to={`/messages/${encodeURIComponent(data.who.handle)}`} onClick={onClose}>
              <Icon name="message" size={15} /> Message
            </Link>
          )}
        </div>
      </div>
    </Modal>
  );
}
