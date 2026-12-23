import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { addressAskOpensAt, type OrderShipTo } from '@shared/shipping';
import { VALUE_LABEL_NAMES } from '@shared/customers';
import { ApiRequestError, api, type CustomerPage, type PartyRef } from '../api';
import { formatDate, formatMoney, timeAgo } from '../format';
import { Icon } from './Icon';
import { AddressText } from './Shipping';
import { Avatar, ErrorNotice, Modal } from './ui';
import { RestrictDialog } from './RestrictDialog';
import { BAN_SCOPE_LABELS, type BanScope } from '@shared/shop-bans';
import { useSession } from '../session';
import '../styles/CustomerPopup.css';

/** The shop whose orders are on screen, so any buyer's name in them can open their card. */
export const CustomerShop = createContext<string | null>(null);

/**
 * A buyer's name in a shop's orders. Pressed, it opens their customer card;
 * where there is no shop or no account to read, it stays the plain name or a
 * link to their profile, as before.
 */
export function BuyerName({ buyer, buyerId, shipTo, className }: {
  buyer: PartyRef;
  buyerId: string | undefined;
  shipTo?: OrderShipTo | null;
  className: string;
}) {
  const storeId = useContext(CustomerShop);
  const [open, setOpen] = useState(false);
  if (!storeId || !buyerId) {
    return buyer.handle
      ? <Link to={`/${buyer.handle}`} className={className}>{buyer.name}</Link>
      : <span className={className}>{buyer.name}</span>;
  }
  return (
    <>
      <button type="button" className={`${className} buyername`} onClick={() => setOpen(true)}
        aria-label={`About ${buyer.name}`} aria-haspopup="dialog">
        <span className="buyername__text">{buyer.name}</span>
        <span className="buyername__go" aria-hidden="true"><Icon name="right" size={10} /></span>
      </button>
      {open && <CustomerPopup buyerId={buyerId} storeId={storeId} name={buyer.name} shipTo={shipTo ?? null} onClose={() => setOpen(false)} />}
    </>
  );
}

const DONE = new Set(['delivered', 'completed']);
const GONE = new Set(['cancelled', 'rejected', 'stopped', 'refunded', 'expired', 'cancelled_reversed', 'payment_reversal_pending']);
function statusTone(status: string): 'ok' | 'bad' | 'live' {
  return DONE.has(status) ? 'ok' : GONE.has(status) ? 'bad' : 'live';
}
/**
 * The order's status in a word or two, read with its money: an order whose
 * buyer says they paid is still `pending_payment` underneath, and must not
 * read "Pending payment" beside a payment waiting for the shop to check.
 */
function statusWord(status: string, paymentStatus?: string): string {
  if (status === 'pending_payment') {
    if (paymentStatus === 'claimed') return 'Payment sent - check it';
    if (paymentStatus === 'paid') return 'Paid';
    if (paymentStatus === 'partially_paid') return 'Part paid';
    return 'Awaiting payment';
  }
  const word = status.replace(/_/g, ' ');
  return word.charAt(0).toUpperCase() + word.slice(1);
}

type History = CustomerPage['history'][number];

/** Two addresses are the same place when the parcel would end up at the same door, with the same person. */
function addressKey(to: OrderShipTo | null): string {
  if (!to) return 'none';
  return [to.name, to.line1, to.line2, to.locality, to.city, to.pincode, to.phone].map((part) => (part ?? '').trim().toLowerCase()).join('|');
}

/** One order, as a card that opens it. */
function OrderCard({ row, onClose }: { row: History; onClose: () => void }) {
  return (
    <li>
      <Link to={`/order/${encodeURIComponent(row.orderId)}`} onClick={onClose} className="custpop__order">
        <span className="custpop__thumb" aria-hidden="true">
          {row.photo ? <img src={row.photo} alt="" loading="lazy" /> : <Icon name="box" size={15} />}
        </span>
        <span className="custpop__orderbody">
          <b>{row.itemName}</b>
          <small>{formatDate(row.placedAt)} · {formatMoney(row.totalMinor)}{row.owedMinor > 0 && row.paymentStatus !== 'claimed' && <em> · {formatMoney(row.owedMinor)} due</em>}</small>
        </span>
        <span className={`custpop__status is-${statusTone(row.status)}`}>{statusWord(row.status, row.paymentStatus)}</span>
      </Link>
    </li>
  );
}

/**
 * One tap: a message to the buyer asking for a delivery address for all these
 * orders, and each order marked as asked, so the buyer's order page asks too.
 */
function AskAddress({ rows, buyerId, storeId, handle, name }: {
  rows: History[]; buyerId: string; storeId: string; handle: string | null; name: string;
}) {
  const asked = rows.map((row) => row.addressAskedAt).filter(Boolean).sort().at(-1) ?? null;
  const [sentAt, setSentAt] = useState<string | null>(asked);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = name.split(' ')[0] || name;
  // One request at a time: a second waits until they have had five hours to answer.
  const opensAt = addressAskOpensAt(sentAt ? { askedAt: sentAt, confirmedAt: null } : null);
  const ask = async () => {
    setBusy(true);
    setError(null);
    try {
      const answer = await api.askCustomerAddress(buyerId, storeId);
      setSentAt(answer.askedAt);
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'asked_recently' && typeof err.detail?.askedAt === 'string') {
        setSentAt(err.detail.askedAt);
      } else {
        setError(err instanceof ApiRequestError ? err.message : 'The message did not send. Try again.');
      }
    } finally {
      setBusy(false);
    }
  };
  if (opensAt) {
    return (
      <div className="custpop__ask">
        <small className="custpop__asked">
          <Icon name="check" size={12} /> Asked {timeAgo(sentAt!)} · waiting for {first}. You can remind them {timeUntil(opensAt)}.
        </small>
      </div>
    );
  }
  return (
    <div className="custpop__ask">
      {sentAt && <small className="custpop__asked"><Icon name="check" size={12} /> Asked {timeAgo(sentAt)} - no answer yet</small>}
      <button type="button" className="btn btn--sm custpop__askbtn" disabled={busy || !handle} onClick={() => void ask()}
        title={handle ? undefined : 'This buyer has no handle to message yet.'}>
        <Icon name="message" size={14} />
        {busy ? 'Asking…' : sentAt ? `Remind ${first}` : 'Ask'}
      </button>
      {error && <small className="custpop__askerr" role="alert">{error}</small>}
    </div>
  );
}

/** "in 5 hours", "in 40 minutes": how long until a time a little ahead. */
function timeUntil(iso: string): string {
  const minutes = Math.max(1, Math.round((Date.parse(iso) - Date.now()) / 60_000));
  if (minutes < 60) return `in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  const hours = Math.round(minutes / 60);
  return `in ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
}

/**
 * Where a set of open orders goes, in one line: tapped, the full address,
 * phone and all, opens beneath it.
 */
function ShipLine({ shipTo, count, grouped = false, ask = null }: {
  shipTo: OrderShipTo | null; count: number; grouped?: boolean;
  /** With no address: the button that asks the buyer for one. */
  ask?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (!shipTo) {
    return (
      <div className="custpop__missing">
        <p className="custpop__ship is-missing">
          <span className="custpop__shipicon" aria-hidden="true"><Icon name="home" size={14} /></span>
          <span>{count === 1 ? 'No address on this order yet' : `No address on these ${count} orders yet`}</span>
        </p>
        {ask}
      </div>
    );
  }
  const place = [shipTo.locality, shipTo.city].filter(Boolean).join(', ');
  return (
    <div className={`custpop__shipwrap${open ? ' is-open' : ''}`}>
      <button type="button" className="custpop__ship" aria-expanded={open} onClick={() => setOpen((now) => !now)}>
        <span className="custpop__shipicon" aria-hidden="true"><Icon name={shipTo.label === 'Office' ? 'bank' : 'home'} size={14} /></span>
        <span className="custpop__shiptext">
          {grouped ? <>{count} {count === 1 ? 'order' : 'orders'} to </> : count > 1 ? <>All {count} ship to </> : <>Ships to </>}
          <b>{shipTo.label}</b>
          <small>{place}{shipTo.pincode ? ` - ${shipTo.pincode}` : ''}</small>
        </span>
        <Icon name="down" size={14} />
      </button>
      {open && <div className="custpop__shipfull"><AddressText address={shipTo} /></div>}
    </div>
  );
}

/**
 * A customer, as the shop sees them: who they are, their history with this
 * shop, how they pay and rate, where the parcel goes, and their profile.
 */
export function CustomerPopup({ buyerId, storeId, name, shipTo, onClose }: {
  buyerId: string;
  storeId: string;
  name: string;
  shipTo: OrderShipTo | null | undefined;
  onClose: () => void;
}) {
  const { user } = useSession();
  const [data, setData] = useState<CustomerPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [restricting, setRestricting] = useState(false);
  const [restricted, setRestricted] = useState<BanScope[]>([]);
  useEffect(() => {
    if (user?.id !== storeId) return;
    void api.shopBans().then(({ bans }) => setRestricted(bans.find((ban) => ban.userId === buyerId)?.scopes ?? [])).catch(() => undefined);
  }, [buyerId, storeId, user?.id]);
  useEffect(() => {
    void api.customer(buyerId, storeId).then(setData)
      .catch((err: unknown) => setError(err instanceof ApiRequestError ? err.message : 'Could not load this customer.'));
  }, [buyerId, storeId]);

  const ratings = data?.reviews.aboutThem ?? [];
  const average = ratings.length ? ratings.reduce((sum, row) => sum + row.rating, 0) / ratings.length : null;
  const shopRatings = data?.reviews.aboutShop ?? [];
  const theirAverage = shopRatings.length ? shopRatings.reduce((sum, row) => sum + row.rating, 0) / shopRatings.length : null;
  const shownName = data?.who.name ?? name;
  const handle = data?.who.handle ?? null;
  const owingOrders = data?.history.filter((row) => row.owedMinor > 0).length ?? 0;
  const r = data?.reliability;
  // Only the counts that happened: three zeros say nothing.
  const record = r ? [
    r.paidUp > 0 && { n: r.paidUp, label: 'paid in full', tone: 'ok' },
    r.cancelled > 0 && { n: r.cancelled, label: 'called off', tone: 'dim' },
    r.neverPaid > 0 && { n: r.neverPaid, label: 'never paid', tone: 'bad' },
    r.disputes > 0 && { n: r.disputes, label: r.disputes === 1 ? 'dispute' : 'disputes', tone: 'bad' },
  ].filter(Boolean) as { n: number; label: string; tone: string }[] : [];
  const trust = data?.trust ?? null;
  // Open orders first, grouped by where they go; finished and called-off ones fold away below.
  const history = data?.history ?? [];
  const active = history.filter((row) => statusTone(row.status) === 'live');
  const past = history.filter((row) => statusTone(row.status) !== 'live');
  const groups: { key: string; shipTo: OrderShipTo | null; rows: History[] }[] = [];
  for (const row of active) {
    const key = addressKey(row.shipTo ?? null);
    const found = groups.find((group) => group.key === key);
    if (found) found.rows.push(row);
    else groups.push({ key, shipTo: row.shipTo ?? null, rows: [row] });
  }
  const activePieces = active.reduce((sum, row) => sum + Math.max(1, row.pieces ?? 1), 0);
  // The ones still missing an address go last.
  groups.sort((a, b) => Number(!a.shipTo) - Number(!b.shipTo));
  const newBuyer = !trust || trust.completed === 0;

  return (
    <Modal title={`Customer: ${shownName}`} layout="panel" bare onClose={onClose}>
      <div className="custpop">
        <header className="custpop__hero">
          <span className="custpop__avatar"><Avatar name={shownName} size={64} /></span>
          <div className="custpop__who">
            <b className="custpop__name">{shownName}</b>
            <small>
              {handle ? `@${handle}` : 'Buyer'}
              {data?.memberSince ? ` · joined ${formatDate(data.memberSince)}` : ''}
            </small>
            <span className="custpop__tags">
              {data?.label && (
                <span className={`custpop__tag custpop__tag--${data.label === 'vip' ? 'vip' : data.label === 'at_risk' ? 'warn' : 'label'}`} title={VALUE_LABEL_NAMES[data.label].hint}>
                  {data.label === 'vip' && <Icon name="star" size={11} />} {VALUE_LABEL_NAMES[data.label].label}{data.label === 'new' ? ' customer' : ''}
                </span>
              )}
              {data?.follows && <span className="custpop__tag custpop__tag--ok"><Icon name="heart" size={11} /> Follows you</span>}
              {r && <span className={`custpop__tag custpop__tag--${r.tone}`} title={r.payHours !== null ? `Usually pays about ${r.payHours < 1 ? 'within the hour' : `${Math.round(r.payHours)} hours`} after ordering (the middle of their orders, counting the first payment on each)` : undefined}><i aria-hidden="true" /> {r.word}</span>}
            </span>
          </div>
        </header>

        {error && <ErrorNotice message={error} />}
        {!data && !error && (
          <div className="custpop__loading" aria-busy="true" aria-label="Loading their history">
            <span /><span /><span />
          </div>
        )}

        {data && (
          <>
            <div className="custpop__figs">
              <div className="custpop__fig">
                <span className="custpop__figicon" aria-hidden="true"><Icon name="bag" size={14} /></span>
                {active.length > 0 ? (
                  <>
                    <b>{active.length}</b>
                    <small>Active {active.length === 1 ? 'order' : 'orders'} with {activePieces} {activePieces === 1 ? 'item' : 'items'}</small>
                  </>
                ) : (
                  <>
                    <b>{data.orders}</b>
                    <small>{data.orders === 1 ? 'Order' : 'Orders'} with you</small>
                  </>
                )}
              </div>
              <div className="custpop__fig">
                <span className="custpop__figicon" aria-hidden="true"><Icon name="wallet" size={14} /></span>
                <b>{formatMoney(data.spentMinor)}</b>
                <small>Spent</small>
              </div>
              <div className="custpop__fig">
                <span className="custpop__figicon" aria-hidden="true"><Icon name="star" size={14} /></span>
                {average !== null
                  ? <><b>{average.toFixed(1)}★</b><small>Your rating</small></>
                  : newBuyer
                    ? <><b>New</b><small>No finished deals yet</small></>
                    : <><b>{Math.round(trust!.score)}<em>/100</em></b><small>Buyer trust</small></>}
              </div>
            </div>

            {data.owedMinor > 0 && (
              <div className="custpop__owes" role="status">
                <Icon name="bell" size={15} />
                <span>Owes you <b>{formatMoney(data.owedMinor)}</b>{owingOrders > 0 ? ` across ${owingOrders} ${owingOrders === 1 ? 'order' : 'orders'}` : ''}
                  {data.nextDueAt ? ` · next due ${formatDate(data.nextDueAt)}` : ''}</span>
              </div>
            )}

            {(record.length > 0 || average !== null || theirAverage !== null || (trust && !newBuyer)) && (
              <ul className="custpop__record" aria-label="Their record">
                {record.map((row) => <li key={row.label} className={`is-${row.tone}`}><b>{row.n}</b> {row.label}</li>)}
                {trust && !newBuyer && average !== null && <li><b>{Math.round(trust.score)}/100</b> trust</li>}
                {trust && !newBuyer && <li><b>{trust.completed}</b> {trust.completed === 1 ? 'deal' : 'deals'} on Figmark</li>}
                {average !== null && <li className="is-ok">You rated them <b>{average.toFixed(1)}★</b></li>}
                {theirAverage !== null && <li className="is-ok">They rated you <b>{theirAverage.toFixed(1)}★</b></li>}
              </ul>
            )}

            {active.length > 0 && (
              <section className="custpop__sec" aria-label="Active orders">
                <h3>Active orders</h3>
                {groups.length === 1 ? (
                  <>
                    <ShipLine shipTo={groups[0]!.shipTo} count={active.length}
                      ask={!groups[0]!.shipTo && <AskAddress rows={active} buyerId={buyerId} storeId={storeId} handle={handle} name={shownName} />} />
                    <ul className="custpop__orders">{active.map((row) => <OrderCard key={row.orderId} row={row} onClose={onClose} />)}</ul>
                  </>
                ) : (
                  <>
                    <p className="custpop__split"><Icon name="truck" size={13} /> These go to {groups.length} different addresses</p>
                    {groups.map((group) => (
                      <div key={group.key} className={`custpop__group${group.shipTo ? '' : ' is-missing'}`}>
                        <ShipLine shipTo={group.shipTo} count={group.rows.length} grouped
                          ask={!group.shipTo && <AskAddress rows={group.rows} buyerId={buyerId} storeId={storeId} handle={handle} name={shownName} />} />
                        <ul className="custpop__orders">{group.rows.map((row) => <OrderCard key={row.orderId} row={row} onClose={onClose} />)}</ul>
                      </div>
                    ))}
                  </>
                )}
              </section>
            )}

            {past.length > 0 && (
              <details className="custpop__past">
                <summary>
                  <span className="custpop__pasticon" aria-hidden="true"><Icon name="box" size={14} /></span>
                  <span>Past orders <span className="custpop__count">{past.length}</span></span>
                  {data.firstAt && <small>since {formatDate(data.firstAt)}</small>}
                </summary>
                <ul className="custpop__orders">{past.slice(0, 10).map((row) => <OrderCard key={row.orderId} row={row} onClose={onClose} />)}</ul>
                {past.length > 10 && <p className="custpop__more">+{past.length - 10} older {past.length - 10 === 1 ? 'order' : 'orders'}</p>}
              </details>
            )}
          </>
        )}

        {/* With open orders the addresses are shown with them; otherwise, this order's. */}
        {data && active.length === 0 && (
          <section className="custpop__sec" aria-label="Delivery address">
            <h3>Delivery address{shipTo?.label && <small>{shipTo.label}</small>}</h3>
            {shipTo ? (
              <div className="custpop__addr">
                <span className="custpop__addricon" aria-hidden="true"><Icon name="home" size={15} /></span>
                <AddressText address={shipTo} />
              </div>
            ) : (
              <p className="custpop__noaddr"><Icon name="home" size={14} /> No delivery address on this order yet.</p>
            )}
          </section>
        )}

        {handle && (
          <div className="custpop__acts">
            <Link className="btn custpop__visit" to={`/${encodeURIComponent(handle)}`} onClick={onClose}>
              <Icon name="user" size={15} /> Visit profile
            </Link>
            <Link className="btn btn--ghost" to={`/messages/${encodeURIComponent(handle)}`} onClick={onClose}>
              <Icon name="message" size={15} /> Message
            </Link>
          </div>
        )}
        {/* Only the shop's owner keeps people out of it: the restriction lives on their account. */}
        {user?.id === storeId && buyerId !== storeId && (
          <button type="button" className="btn btn--quiet btn--sm custpop__restrict" onClick={() => setRestricting(true)}>
            ⛔ {restricted.length === 0 ? `Restrict or ban ${shownName}` : `Restricted: ${restricted.map((scope) => BAN_SCOPE_LABELS[scope].toLowerCase()).join(', ')} - change`}
          </button>
        )}
      </div>
      {restricting && (
        <RestrictDialog userId={buyerId} name={shownName} onClose={() => setRestricting(false)} onDone={setRestricted} />
      )}
    </Modal>
  );
}
