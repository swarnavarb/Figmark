import { useCallback, useEffect, useState, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PAYMENT_METHOD_LABELS, allocatePayment } from '@shared/payments';
import { ApiRequestError, api, type ItemGroup, type MyWaitlistEntry, type QuoteRow, type RequestRow } from '../api';
import { requestIsOpen } from '@shared/service-work';
import { LoadsMore } from '../components/LoadsMore';
import { QuoteRowCard, RequestRowCard } from '../components/ServiceWorkKit';
import { BuyerLotBox, ItemRow, LotPeek, ShelfTrack, dueOf } from '../components/BuyerLots';
import { Modal } from '../components/LotFields';
import { EmptyState, ErrorNotice, LoadFailed, Thumb } from '../components/ui';
import { ItemCard, PriceChangeNote } from '../components/ListingBlocks';
import { Svg } from '../components/BlockIcons';
import { formatMoney, timeAgo } from '../format';
import { compressImage } from '../imageCompress';
import { useToast } from '../components/Feedback';
import { SkelCards, SkelPurchases } from '../components/PageSkeletons';
import { PayClock } from '../components/PayClock';

type Item = ItemGroup['items'][number];

function lotTitle(group: ItemGroup): string {
  if (group.lot) return group.lot.name;
  return group.kind === 'awaiting' ? 'Waiting for a lot' : 'In hand · ships from the seller';
}

/** Only what the buyer went ahead with; the rest is still their cart. */
function placedOnly(groups: ItemGroup[]): ItemGroup[] {
  return groups
    .map((group) => ({ ...group, items: group.items.filter((item) => item.placed) }))
    .filter((group) => group.items.length > 0);
}

/** Pressed Buy, never paid or booked - one flat list, newest first. */
function cartOnly(groups: ItemGroup[]): { item: Item; group: ItemGroup }[] {
  return groups
    .flatMap((group) => group.items.filter((item) => !item.placed).map((item) => ({ item, group })))
    .sort((a, b) => b.item.createdAt.localeCompare(a.item.createdAt));
}

/** The cart by shop, in the order each shop's newest item was added. */
function byShop(entries: { item: Item; group: ItemGroup }[]) {
  const shops = new Map<string, { sellerId: string; sellerName: string; sellerHandle: string | null; currency: string; totalMinor: number; entries: typeof entries }>();
  for (const entry of entries) {
    const { group, item } = entry;
    const shop = shops.get(group.sellerId) ?? {
      sellerId: group.sellerId, sellerName: group.sellerName, sellerHandle: group.sellerHandle, currency: item.currency, totalMinor: 0, entries: [],
    };
    shop.entries.push(entry);
    if (!item.unavailable) shop.totalMinor += item.totalMinor;
    shops.set(group.sellerId, shop);
  }
  return [...shops.values()];
}

const arrived = (item: Item) => item.status === 'delivered';

/**
 * Everything this person has bought, sorted by what it is waiting on rather
 * than by which shop it came from.
 *
 * First whatever needs them - a payment, an "it arrived". Then the boxes on
 * their way, one per lot, which open to show what of theirs is inside. Then
 * anything sold off a shop's shelf, which never rides a lot and gets its own
 * three stops, and anything still waiting for a lot to be opened. Last, the
 * shelf of what has arrived.
 */
export function PurchasesPage() {
  const [groups, setGroups] = useState<ItemGroup[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState<ItemGroup | null>(null);
  const [peeking, setPeeking] = useState<ItemGroup | null>(null);
  const [cartCount, setCartCount] = useState(0);
  // What arrived long ago is counted by the server and fetched only on reaching the end.
  const [olderCount, setOlderCount] = useState(0);
  const [allHistory, setAllHistory] = useState(false);
  const [services, setServices] = useState<{ requests: RequestRow[]; quotes: QuoteRow[] } | null>(null);
  // Null until asked, so an empty list is never shown before the answer comes back.
  const [waitlists, setWaitlists] = useState<MyWaitlistEntry[] | null>(null);
  // `?pay=<order>` - the order page's "Pay more" lands here with its dialog open.
  const [params, setParams] = useSearchParams();
  const payFor = params.get('pay');

  const load = useCallback(async () => {
    try {
      setError(null);
      const answer = await api.myItems(allHistory ? { history: 'all' } : {});
      const all = answer.groups;
      setOlderCount(answer.olderCount ?? 0);
      setGroups(placedOnly(all));
      setCartCount(cartOnly(all).length);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load your purchases.');
    }
  }, [allHistory]);
  useEffect(() => { void load(); }, [load]);
  // Pre-orders they joined the waitlist of: not orders yet, but theirs to follow.
  const [waitlistsFailed, setWaitlistsFailed] = useState(false);
  const loadWaitlists = useCallback(() => {
    setWaitlistsFailed(false);
    void api.myWaitlist().then((result) => setWaitlists(result.entries)).catch(() => setWaitlistsFailed(true));
  }, []);
  useEffect(loadWaitlists, [loadWaitlists]);
  // Parcels sent with a forwarder and work asked of an artist: tracked here with everything else bought.
  const [servicesFailed, setServicesFailed] = useState(false);
  const loadServices = useCallback(() => {
    setServicesFailed(false);
    void Promise.all([api.myServiceRequests(), api.myServiceQuotes()])
      .then(([requests, quotes]) => setServices({ requests: requests.requests, quotes: quotes.quotes }))
      .catch(() => setServicesFailed(true));
  }, []);
  useEffect(loadServices, [loadServices]);
  useEffect(() => {
    if (!payFor || !groups) return;
    const group = groups.find((entry) => entry.items.some((item) => item.id === payFor && item.canPayMore));
    if (group) setPaying(group);
    setParams((now) => { now.delete('pay'); return now; }, { replace: true });
  }, [payFor, groups, setParams]);

  const all = groups ?? [];
  const items = all.flatMap((group) => group.items);
  const toPay = items.filter((item) => item.canPay);
  // A balance after an advance is money owed too, and has its own button.
  const toPayMore = items.filter((item) => item.canPayMore && !item.canPay);
  const owing = [...toPay, ...toPayMore];
  const owedMinor = owing.reduce((sum, item) => sum + dueOf(item), 0);
  const groupOf = (item: Item) => all.find((group) => group.items.some((entry) => entry.id === item.id)) ?? null;
  // A lot stays a box on its way until everything of theirs in it has arrived.
  const boxes = all.filter((group) => group.kind === 'lot' && group.items.some((item) => !arrived(item)));
  const shelf = all.filter((group) => group.kind === 'direct').flatMap((group) => group.items).filter((item) => !arrived(item));
  const waiting = all.filter((group) => group.kind === 'awaiting')
    .flatMap((group) => group.items.map((item) => ({ item, sellerName: group.sellerName })))
    .filter(({ item }) => !arrived(item));
  const landed = items.filter(arrived).sort((a, b) => (b.deliveredAt ?? '').localeCompare(a.deliveredAt ?? ''));
  const uncollected = landed.some((item) => !item.inCollection);
  const openWork = (services?.requests ?? []).filter((row) => requestIsOpen(row.request));
  const doneWork = (services?.requests ?? []).filter((row) => !requestIsOpen(row.request)).slice(0, 5);
  const quotes = services?.quotes ?? [];
  const hasServices = openWork.length + doneWork.length + quotes.length > 0;
  // Accepted places are money to pay against a clock: they lead the list.
  const waits = waitlists ?? [];
  const waitlistsInOrder = [...waits.filter((entry) => entry.accepted), ...waits.filter((entry) => !entry.accepted)];
  const waitlistSection = waits.length > 0 && (
    <section className="purch__section">
      <h2 className="purch__h">⏳ On a waitlist <span className="faint">full pre-orders - the seller accepts or rejects you</span></h2>
      <div className="stack" style={{ gap: 10 }}>
        {waitlistsInOrder.map((entry) => entry.accepted ? (
          // Accepted: money to pay against a clock - the item, the deal, the countdown, one button.
          <Link key={entry.listingId} to={`/listing/${entry.listingId}`} className="waitcard is-accepted"
            aria-label={`${entry.title}: accepted, pay for ${entry.units === 1 ? '1 spot' : `${entry.units} spots`}`}>
            <Thumb seed={entry.listingId} label={entry.title} photo={entry.photo ? { url: entry.photo } : null} />
            <span className="waitcard__text">
              <span className="waitcard__badge">✓ Accepted off the waitlist</span>
              <b>{entry.title}</b>
              <span className="faint">{entry.shopName} · {formatMoney(entry.priceMinor, entry.currency)}{entry.units > 1 ? ` × ${entry.units}` : ''}</span>
            </span>
            <span className="waitcard__deal">
              Pay for <b>exactly {entry.units === 1 ? '1 spot' : `${entry.units} spots`}</b> before the clock runs out, or {entry.units === 1 ? 'it goes' : 'they go'} to the next buyer.
              {entry.unitsWas != null && entry.unitsWas !== entry.units && (
                <span className="waitcard__note">
                  The seller changed your spots from {entry.unitsWas} to {entry.units}{entry.requestedUnits && entry.requestedUnits !== entry.unitsWas ? ` (you asked for ${entry.requestedUnits})` : ''}.
                </span>
              )}
            </span>
            {entry.dueAt && <PayClock dueAt={entry.dueAt} fromAt={entry.payFrom} size="sm" />}
            <span className="waitcard__pay" aria-hidden="true">
              <span>Pay for {entry.units === 1 ? '1 spot' : `${entry.units} spots`}</span>
              <span className="waitcard__payamt">{formatMoney(entry.priceMinor * entry.units, entry.currency)} <i>→</i></span>
            </span>
          </Link>
        ) : (
          <Link key={entry.listingId} to={`/listing/${entry.listingId}`} className="waitcard">
            <Thumb seed={entry.listingId} label={entry.title} photo={entry.photo ? { url: entry.photo } : null} />
            <span className="waitcard__text">
              <b>{entry.title}</b>
              <span className="faint">{entry.shopName} · {formatMoney(entry.priceMinor, entry.currency)}{entry.units > 1 ? ` × ${entry.units}` : ''}</span>
              <span className="waitcard__tag">#{entry.position} on the waitlist · joined {timeAgo(entry.joinedAt)}</span>
              {entry.unitsWas != null && entry.unitsWas !== entry.units && (
                <span className="waitcard__tag">The seller changed your request from {entry.unitsWas} to {entry.units} spot{entry.units === 1 ? '' : 's'}</span>
              )}
            </span>
            <span className="waitcard__go" aria-hidden="true">→</span>
          </Link>
        ))}
      </div>
    </section>
  );
  // What an item needs from them sits on the item itself.
  const needFor = (item: Item) => <ItemNeed item={item} onPayMore={() => { const group = groupOf(item); if (group) setPaying(group); }} />;
  const serviceSection = hasServices && (
    <section className="purch__section">
      <h2 className="purch__h">✈️ Shipping & services <span className="faint">parcels with forwarders, work with artists</span></h2>
      <div className="stack" style={{ gap: 10 }}>
        {openWork.map((row) => (
          <RequestRowCard key={row.request.id} request={row.request} due={row.due} side="customer" actions={row.actions}
            to={`/services/requests/${row.request.kind}/${row.request.ownerId}/${row.request.id}`} />
        ))}
        {quotes.map((row) => (
          <QuoteRowCard key={row.quote.id} quote={row.quote} usable={row.usable} side="customer"
            to={`/services/quotes/${row.quote.kind}/${row.quote.ownerId}/${row.quote.id}`} />
        ))}
        {doneWork.length > 0 && (
          <details>
            <summary className="faint">Finished · {doneWork.length}</summary>
            <div className="stack" style={{ gap: 10, marginTop: 10 }}>
              {doneWork.map((row) => (
                <RequestRowCard key={row.request.id} request={row.request} due={row.due} side="customer" actions={row.actions}
                  to={`/services/requests/${row.request.kind}/${row.request.ownerId}/${row.request.id}`} />
              ))}
            </div>
          </details>
        )}
      </div>
    </section>
  );

  return (
    <main className="page">
      <header className="cartbox rise">
        <span className="cartbox__icon"><Svg name="box" size={24} /></span>
        <div className="cartbox__text">
          <h1 className="cartbox__title">My Purchases</h1>
          <p className="cartbox__lede">Everything you ordered or booked, and where it is.</p>
        </div>
        {items.length + olderCount > 0 && (
          <div className="cartbox__sum">
            <span>{items.length + olderCount} {items.length + olderCount === 1 ? 'item' : 'items'}</span>
            {owedMinor > 0 && <b>{formatMoney(owedMinor, owing[0]?.currency)} due</b>}
          </div>
        )}
      </header>

      {cartCount > 0 && (
        <Link to="/cart" className="cartnudge">
          🛒 <b>{cartCount} {cartCount === 1 ? 'item' : 'items'} in your cart</b>
          <span>Finish checkout →</span>
        </Link>
      )}

      {error && <ErrorNotice message={error} />}
      {/* Said above the rest: an accepted place has a clock running, and must not just go missing. */}
      {waitlistsFailed && <LoadFailed what="the waitlists you are on" onRetry={loadWaitlists} />}
      {servicesFailed && <LoadFailed what="your shipping and services" onRetry={loadServices} />}
      {/* Every list this page draws from is asked for at once; the skeleton
          stays until all of them answer, so "No purchases yet" never flashes
          before a waitlist or a service request shows up. */}
      {!groups || !(services || servicesFailed) || !(waitlists || waitlistsFailed) ? (
        !error && <SkelPurchases />
      ) : groups.length === 0 && olderCount === 0 && (hasServices || waits.length > 0) ? (
        <div className="stack purch">
          {waitlistSection}
          {serviceSection}
        </div>
      ) : groups.length === 0 && olderCount === 0 ? !waitlistsFailed && !servicesFailed && (
        <EmptyState icon="🛍️" title="No purchases yet">
          Orders you pay for or book show up here.{' '}
          {cartCount > 0 ? <Link to="/cart">Finish what is in your cart →</Link> : <Link to="/">Go find something fun →</Link>}
        </EmptyState>
      ) : (
        <div className="stack purch">
          {waitlistSection}

          {serviceSection}

          {boxes.length > 0 && (
            <section className="purch__section">
              <h2 className="purch__h">📦 Boxes on their way <span className="faint">tap one to look inside</span></h2>
              <div className="lot-grid lot-grid--buyer">
                {boxes.map((group) => (
                  <BuyerLotBox key={group.key} group={group} onOpen={() => setPeeking(group)} />
                ))}
              </div>
            </section>
          )}

          {shelf.length > 0 && (
            <section className="purch__section">
              <h2 className="purch__h">🏠 Straight from the shop <span className="faint">in hand, no lot needed</span></h2>
              <div className="stack" style={{ gap: 10 }}>
                {shelf.map((item) => (
                  <div key={item.id} className="shelfcard">
                    <ItemRow item={item} />
                    <ShelfTrack item={item} />
                    {needFor(item)}
                  </div>
                ))}
              </div>
            </section>
          )}

          {waiting.length > 0 && (
            <section className="purch__section">
              <h2 className="purch__h">🧾 Orders placed <span className="faint">not in a shipment lot yet</span></h2>
              <div className="stack" style={{ gap: 10 }}>
                {waiting.map(({ item, sellerName }) => {
                  const need = needFor(item);
                  return item.canPay || item.canPayMore || item.canConfirm ? (
                    <div key={item.id} className="shelfcard">
                      <ItemRow item={item} seller={sellerName} note="Not in a lot yet — you will see its box here once it is." />
                      {need}
                    </div>
                  ) : <ItemRow key={item.id} item={item} seller={sellerName} note="Not in a lot yet — you will see its box here once it is." />;
                })}
              </div>
            </section>
          )}

          {landed.length > 0 && (
            <section className="purch__section">
              <h2 className="purch__h">🎁 Arrived</h2>
              <div className="arrived">
                {landed.map((item) => (
                  <Link key={item.id} to={`/order/${item.id}${item.canConfirm ? '?arrived=1' : ''}`}
                    className={`arrived__item${item.canConfirm ? ' arrived__item--ask' : ''}`}>
                    <Thumb seed={item.id} label={item.itemName} photo={item.photo ? { url: item.photo } : null} />
                    <span className="arrived__name">{item.itemName}</span>
                    {item.canConfirm
                      ? <span className="arrived__tag arrived__tag--ask">📬 Did it arrive?</span>
                      : dueOf(item) > 0
                        ? <span className="arrived__tag arrived__tag--ask">{formatMoney(item.outstandingMinor, item.currency)} still owed</span>
                      : item.inCollection
                        ? <span className="arrived__tag">On your shelf</span>
                        : <span className="arrived__tag">Unboxed ✓</span>}
                  </Link>
                ))}
              </div>
              {uncollected && (
                <Link to="/me?tab=collection#ready" className="btn btn--quiet btn--block">🎁 Add them to your collection</Link>
              )}
            </section>
          )}

          {olderCount > 0 && (
            <LoadsMore onReach={() => (allHistory ? void load() : setAllHistory(true))}
              busy={allHistory && !error} failed={allHistory && error !== null} ahead={300} />
          )}
        </div>
      )}

      {peeking && (
        <LotPeek group={peeking} onClose={() => setPeeking(null)}
          onPayMore={() => { setPaying(peeking); setPeeking(null); }} />
      )}
      {paying && (
        <PayMore group={paying} onClose={() => setPaying(null)}
          onPaid={async () => { setPaying(null); await load(); }} />
      )}
    </main>
  );
}

/**
 * What one item needs from the buyer, on the item: pay for it, pay the
 * balance after an advance, or say it arrived. Nothing when it needs nothing.
 */
function ItemNeed({ item, onPayMore }: { item: Item; onPayMore: () => void }) {
  if (item.canPay) {
    return (
      <Link to={`/order/${item.id}`} className="itemneed itemneed--pay">
        💳 Pay {formatMoney(item.outstandingMinor, item.currency)} →
      </Link>
    );
  }
  if (item.canPayMore) {
    return (
      <button type="button" className="itemneed itemneed--pay" onClick={onPayMore}>
        {item.shippingOwedMinor
          ? <>📦 Pay {formatMoney(item.shippingOwedMinor, item.currency)} shipping</>
          : <>💳 Pay the balance · {formatMoney(item.outstandingMinor, item.currency)} left</>}
      </button>
    );
  }
  if (item.canConfirm) {
    return (
      <Link to={`/order/${item.id}`} className="itemneed itemneed--ok">
        📬 It arrived? Tell the shop →
      </Link>
    );
  }
  return null;
}

/**
 * The cart: every Buy that was never paid or booked.
 *
 * Nothing here is an order yet - the seller has not been told, and no stock is
 * held. Finishing checkout is what moves an item across to My Purchases.
 */
export function CartPage() {
  const [items, setItems] = useState<{ item: Item; group: ItemGroup }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();

  async function discard(item: Item, save: boolean) {
    setBusy(item.id);
    try {
      await api.discardCheckout(item.id, save);
      setItems((now) => now && now.filter((entry) => entry.item.id !== item.id));
      toast(save ? `${item.itemName} moved to Saved.` : `${item.itemName} removed from your cart.`, 'ok');
    } catch (err) {
      toast(err instanceof ApiRequestError ? err.message : 'That did not work.', 'error');
    } finally {
      setBusy(null);
    }
  }

  const loadCart = useCallback(() => api.myItems()
    .then((result) => setItems(cartOnly(result.groups)))
    .catch((err: unknown) => setError(err instanceof ApiRequestError ? err.message : 'Could not load your cart.')), []);
  useEffect(() => { void loadCart(); }, [loadCart]);

  /** One more or one fewer, priced again by the server before it shows. */
  async function setQuantity(item: Item, quantity: number) {
    setBusy(item.id);
    try {
      await api.setCheckoutQuantity(item.id, quantity);
      await loadCart();
    } catch (err) {
      toast(err instanceof ApiRequestError ? err.message : 'Could not change the quantity.', 'error');
    } finally {
      setBusy(null);
    }
  }

  // What can still be bought; an item that sold out is shown but not counted.
  const total = (items ?? []).reduce((sumMinor, { item }) => sumMinor + (item.unavailable ? 0 : item.totalMinor), 0);

  return (
    <main className="page">
      <header className="cartbox rise">
        <span className="cartbox__icon"><Svg name="cart" size={24} /></span>
        <div className="cartbox__text">
          <h1 className="cartbox__title">Your cart</h1>
          <p className="cartbox__lede">Things you added or pressed Buy on, by shop. Nothing is ordered until you pay or book.</p>
        </div>
        {items && items.length > 0 && (
          <div className="cartbox__sum">
            <span>{items.length} {items.length === 1 ? 'item' : 'items'}</span>
            <b>{formatMoney(total, items[0]?.item.currency)}</b>
          </div>
        )}
      </header>

      {error && <ErrorNotice message={error} />}
      {!items ? (
        !error && <SkelCards n={2} h={170} />
      ) : items.length === 0 ? (
        <EmptyState icon={<Svg name="cart" size={26} />} title="Your cart is empty">
          Add anything you like and it waits here. <Link to="/">Go find something fun →</Link>
        </EmptyState>
      ) : (
        <div className="stack">
          {byShop(items).map((shop) => (
            <section key={shop.sellerId} className="cartshop stack" aria-label={`From ${shop.sellerName}`}>
              {/* Each shop is its own checkout, so its items and their sum sit together. */}
              <header className="cartshop__head">
                {shop.sellerHandle
                  ? <Link to={`/${encodeURIComponent(shop.sellerHandle)}`} className="cartshop__name">{shop.sellerName}</Link>
                  : <b className="cartshop__name">{shop.sellerName}</b>}
                <span className="cartshop__sum">
                  {shop.entries.length} {shop.entries.length === 1 ? 'item' : 'items'} · <b>{formatMoney(shop.totalMinor, shop.currency)}</b>
                </span>
              </header>
              {shop.entries.map(({ item }, n) => (
            <ItemCard key={item.id} i={n + 1}
              to={`/listing/${item.listingId}`}
              photo={item.photo ?? null}
              name={item.itemName}
              meta={<>Added {timeAgo(item.createdAt)}</>}
              facts={[
                { label: 'Total', value: formatMoney(item.totalMinor, item.currency), tone: 'accent' },
                { label: 'Qty', value: item.quantity },
                { label: 'Stock', value: item.inHand ? <><Svg name="home" size={13} /> In hand</> : <><Svg name="ship" size={13} /> Import</>, tone: item.inHand ? 'ok' : undefined },
                item.unavailable
                  ? { label: 'Status', value: 'Unavailable', tone: 'danger' }
                  : { label: 'Status', value: 'Not placed', tone: 'warn' },
              ]}>
              {item.unavailable && (
                <p className="cartnote cartnote--gone"><Svg name="box" size={14} /> {item.unavailable}</p>
              )}
              {!item.unavailable && item.priceChange && <PriceChangeNote change={item.priceChange} currency={item.currency} />}
              {!item.unavailable && item.maxQuantity != null && item.maxQuantity > 1 && (
                <span className="cartqty" role="group" aria-label={`Quantity of ${item.itemName}`}>
                  <button type="button" className="btn btn--ghost btn--sm" aria-label="One fewer"
                    disabled={busy === item.id || item.quantity <= 1} onClick={() => void setQuantity(item, item.quantity - 1)}>−</button>
                  <b aria-live="polite">{item.quantity}</b>
                  <button type="button" className="btn btn--ghost btn--sm" aria-label="One more"
                    disabled={busy === item.id || item.quantity >= item.maxQuantity} onClick={() => void setQuantity(item, item.quantity + 1)}>+</button>
                </span>
              )}
              <span className="cartacts">
                <button type="button" className="btn btn--ghost btn--sm" disabled={busy === item.id}
                  onClick={() => void discard(item, true)}><Svg name="heart" size={13} /> Move to saved</button>
                <button type="button" className="btn btn--quiet btn--sm is-danger" disabled={busy === item.id}
                  onClick={() => void discard(item, false)}>Remove</button>
              </span>
              {!item.unavailable && <Link to={`/order/${item.id}`} className="btn icard__go">Checkout →</Link>}
            </ItemCard>
              ))}
            </section>
          ))}
        </div>
      )}
    </main>
  );
}

/**
 * Choose items, enter an amount, see exactly where it goes, then confirm.
 *
 * The preview runs the same allocation the server records, so what is shown
 * before Confirm is what happens after it.
 */
export function PayMore({ group, onClose, onPaid }: {
  group: ItemGroup; onClose: () => void; onPaid: () => void | Promise<void>;
}) {
  const eligible = group.items.filter((item) => item.canPayMore);
  const [picked, setPicked] = useState<string[]>(() => eligible.slice(0, 1).map((item) => item.id));
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [screenshot, setScreenshot] = useState<string | null>(null);
  const [shrinking, setShrinking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** The payment's screenshot, shrunk on this device before it is sent. */
  async function pickShot(file: File | undefined) {
    if (!file) return;
    setShrinking(true);
    setError(null);
    try {
      setScreenshot(await compressImage(file));
    } catch {
      setError('That image could not be read. A PNG or JPEG screenshot works.');
    } finally {
      setShrinking(false);
    }
  }

  const currency = eligible[0]?.currency ?? 'INR';
  const byId = new Map(eligible.map((item) => [item.id, item]));
  const selected = picked.map((id) => byId.get(id)!).filter(Boolean);
  const methods = new Set(selected.map((item) => item.method));
  const method = selected[0]?.method ?? eligible[0]?.method ?? 'direct';
  const amountMinor = Math.round((Number(amount) || 0) * 100);
  const plan = allocatePayment(
    amountMinor,
    selected.map((item) => ({ id: item.id, outstandingMinor: item.outstandingMinor })),
    eligible.filter((item) => item.method === method)
      .map((item) => ({ id: item.id, outstandingMinor: item.outstandingMinor })),
  );

  const toggle = (id: string) =>
    setPicked((now) => (now.includes(id) ? now.filter((entry) => entry !== id) : [...now, id]));

  // One payment, one key: pressing again after a dropped connection cannot pay twice.
  const payKey = useMemo(() => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`, [picked, amountMinor, screenshot]); // eslint-disable-line react-hooks/exhaustive-deps -- a different payment gets its own

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await api.payMore({ key: payKey, orderIds: picked, amountMinor, reference: reference.trim() || undefined, screenshot: screenshot ?? undefined });
      await onPaid();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That payment did not go through.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`💳 Pay more · ${lotTitle(group)}`} onClose={onClose}>
      <div className="stack">
        <span className="faint">Tap items in the order you want them paid off.</span>
        <div className="stack" style={{ gap: 8 }}>
          {eligible.map((item) => {
            const order = picked.indexOf(item.id);
            return (
              <button key={item.id} type="button" className={`alloc__pick${order >= 0 ? ' is-on' : ''}`}
                onClick={() => toggle(item.id)} aria-pressed={order >= 0}>
                <span className="alloc__num">{order >= 0 ? order + 1 : '+'}</span>
                <span className="alloc__name">{item.itemName}</span>
                <span className="alloc__nums">
                  <small>Total {formatMoney(item.totalMinor, currency)}</small>
                  <small>Paid {formatMoney(item.paidMinor, currency)}</small>
                  <b>Due {formatMoney(item.outstandingMinor, currency)}</b>
                </span>
              </button>
            );
          })}
        </div>

        <label className="field">
          <span>Payment amount (₹)</span>
          <input type="number" min="1" inputMode="decimal" value={amount} placeholder="6000"
            onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label className="field">
          <span>Transaction reference (optional)</span>
          <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UTR / UPI ref" />
        </label>
        {method === 'direct' && (
          <label className="field">
            <span>Screenshot of the payment (required)</span>
            <input type="file" accept="image/*" required onChange={(e) => void pickShot(e.target.files?.[0])} />
            <span className="field__hint">
              {shrinking ? 'Compressing it…' : 'Compressed on this device before it is sent. The seller checks it before confirming.'}
            </span>
          </label>
        )}
        {screenshot && (
          <div className="row" style={{ alignItems: 'flex-start', gap: 8 }}>
            <img loading="lazy" decoding="async" src={screenshot} alt="Your payment screenshot" className="proof" style={{ maxWidth: 160 }} />
            <button type="button" className="btn btn--sm btn--quiet" onClick={() => setScreenshot(null)}>Remove</button>
          </div>
        )}

        {amountMinor > 0 && selected.length > 0 && (
          <div className="alloc">
            <b>Where it goes</b>
            {plan.lines.map((line) => (
              <div key={line.orderId} className="alloc__line">
                <span>{byId.get(line.orderId)?.itemName}{line.spill ? ' ↪︎' : ''}</span>
                <span>
                  {formatMoney(line.amountMinor, currency)}{' '}
                  <span className={`badge badge--${line.completes ? 'ok' : 'warn'}`}>{line.completes ? 'Complete' : 'Partial'}</span>
                </span>
              </div>
            ))}
            {plan.extraMinor > 0 && (
              <div className="alloc__line alloc__line--extra">
                <span>💰 Extra payment / credit</span>
                <span>{formatMoney(plan.extraMinor, currency)}</span>
              </div>
            )}
            <div className="alloc__line alloc__line--total">
              <span>Total payment</span><b>{formatMoney(amountMinor, currency)}</b>
            </div>
            <div className="alloc__line">
              <span>Payment method</span><span className="badge badge--aqua">{PAYMENT_METHOD_LABELS[method]}</span>
            </div>
          </div>
        )}

        {methods.size > 1 && (
          <p className="notice notice--warn">These items were paid different ways. Pay them one method at a time.</p>
        )}
        {error && <ErrorNotice message={error} />}
        <button type="button" className="btn btn--lg btn--block"
          disabled={busy || shrinking || amountMinor <= 0 || selected.length === 0 || methods.size > 1
            || (method === 'direct' && !screenshot)}
          onClick={() => void confirm()}>
          {busy ? 'Paying…' : `Confirm ${amountMinor > 0 ? formatMoney(amountMinor, currency) : ''}`}
        </button>
        {method === 'direct' && !screenshot && (
          <span className="field__hint" style={{ marginTop: -6 }}>Add the screenshot of the payment first.</span>
        )}
      </div>
    </Modal>
  );
}
