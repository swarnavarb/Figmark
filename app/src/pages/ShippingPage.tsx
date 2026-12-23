import { useEffect, useState } from 'react';
import type { AddressInput, ShippingAddress } from '@shared/shipping';
import { ApiRequestError, api, type AddressBook } from '../api';
import { Icon, type IconName } from '../components/Icon';
import { PageHero } from '../components/PageHero';
import { AddressForm, AddressText, emptyAddressInput } from '../components/Shipping';
import { ErrorNotice, PageError, useConfirm } from '../components/ui';
import { PageLoading } from '../components/Feedback';
import '../styles/ShippingPage.css';

const LABEL_ICON: Record<string, IconName> = { Home: 'home', Office: 'bank' };

/**
 * Shipping details, from the profile menu: up to five addresses, one the
 * default. Every order takes the default when it is placed, unless the buyer
 * picks another for that order.
 */
export function ShippingPage() {
  const [book, setBook] = useState<AddressBook | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<ShippingAddress | 'new' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();

  useEffect(() => {
    api.addresses().then(setBook).catch((err) => setLoadError(err instanceof ApiRequestError ? err.message : 'Could not load your addresses.'));
  }, []);

  if (!book && loadError) return <PageError message={loadError} />;
  if (!book) return <PageLoading />;

  const run = async (work: () => Promise<AddressBook>, said: string) => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const next = await work();
      setBook(next);
      setEditing(null);
      const filled = next.filled ?? 0;
      setDone(filled > 0 ? `${said} It's now on ${filled === 1 ? 'your open order' : `your ${filled} open orders`} that had no address.` : said);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const save = (value: AddressInput) => {
    if (editing === 'new') void run(() => api.addAddress(value), 'Address saved.');
    else if (editing) void run(() => api.editAddress(editing.id, value), 'Address updated.');
  };
  const remove = async (address: ShippingAddress) => {
    const yes = await confirm({ title: 'Remove this address?', body: `${address.label}: ${address.line1}, ${address.city}`, action: 'Remove', danger: true });
    if (yes) void run(() => api.removeAddress(address.id), 'Address removed.');
  };

  const saved = book.addresses.length;
  const full = saved >= book.max;
  // Default first, then the rest in the order they were added.
  const addresses = [...book.addresses].sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  const meter = (
    <span className="shipmeter" aria-label={`${saved} of ${book.max} addresses saved`}>
      <span className="shipmeter__dots" aria-hidden="true">
        {Array.from({ length: book.max }, (_, index) => <i key={index} className={index < saved ? 'is-on' : ''} />)}
      </span>
      {saved} of {book.max} saved
    </span>
  );

  return (
    <div className="shippage">
      {dialog}
      <PageHero icon="truck" tone="lime" title="Shipping details" aside={meter}>
        Where sellers send your parcels. Your default goes on every new order.
      </PageHero>
      {done && <p className="notice notice--ok shippage__done" role="status"><Icon name="check" size={14} /> {done}</p>}

      {editing ? (
        <section className="shipedit">
          <div className="shipedit__head">
            <span className="shipcard__icon" aria-hidden="true"><Icon name={editing === 'new' ? 'plus' : LABEL_ICON[editing.label] ?? 'tag'} size={16} /></span>
            <h2>{editing === 'new' ? 'New address' : `Edit ${editing.label}`}</h2>
          </div>
          <AddressForm
            initial={editing === 'new' ? { ...emptyAddressInput(book.registered), isDefault: saved === 0 } : editing}
            registeredPhone={book.registered.phone}
            onSave={save} onCancel={() => { setEditing(null); setError(null); }} busy={busy} error={error}
            canDefault={!(editing !== 'new' && editing.isDefault)} />
        </section>
      ) : (
        <>
          {error && <ErrorNotice message={error} />}
          {saved === 0 ? (
            <section className="shipempty">
              <span className="shipempty__icon" aria-hidden="true"><Icon name="truck" size={26} /></span>
              <b>No addresses yet</b>
              <p>Add where you want parcels delivered. Your registered phone number is filled in for you.</p>
              <button type="button" className="btn shipempty__add" onClick={() => { setDone(null); setEditing('new'); }}>
                <Icon name="plus" size={15} /> Add your first address
              </button>
            </section>
          ) : (
            <ul className="shiplist">
              {addresses.map((address, index) => (
                <li key={address.id} className={`shipcard${address.isDefault ? ' is-default' : ''}`} style={{ animationDelay: `${index * 50}ms` }}>
                  <div className="shipcard__head">
                    <span className="shipcard__icon" aria-hidden="true"><Icon name={LABEL_ICON[address.label] ?? 'tag'} size={16} /></span>
                    <span className="shipcard__label">{address.label}</span>
                    {address.isDefault && <span className="shipcard__default"><Icon name="check" size={11} /> Default</span>}
                  </div>
                  <AddressText address={address} />
                  <div className="shipcard__actions">
                    {!address.isDefault && (
                      <button type="button" className="shipcard__act" disabled={busy}
                        onClick={() => void run(() => api.defaultAddress(address.id), `${address.label} is now your default.`)}>
                        <Icon name="star" size={14} /> Make default
                      </button>
                    )}
                    <button type="button" className="shipcard__act" disabled={busy} onClick={() => { setDone(null); setEditing(address); }}>
                      <Icon name="compose" size={14} /> Edit
                    </button>
                    <button type="button" className="shipcard__act shipcard__remove" disabled={busy} onClick={() => void remove(address)}>
                      <Icon name="trash" size={14} /> Remove
                    </button>
                  </div>
                </li>
              ))}
              <li>
                <button type="button" className="shipadd" disabled={full} onClick={() => { setDone(null); setEditing('new'); }}>
                  <span className="shipadd__plus" aria-hidden="true"><Icon name="plus" size={18} /></span>
                  <span>
                    <b>{full ? 'Address book full' : 'Add a new address'}</b>
                    <small>{full ? `Remove one to add another - ${book.max} at most.` : `${book.max - saved} more ${book.max - saved === 1 ? 'slot' : 'slots'} left`}</small>
                  </span>
                </button>
              </li>
            </ul>
          )}
          <p className="shippage__tip">
            <Icon name="truck" size={13} /> You can send one order to a different address from its order page, until it ships.
          </p>
        </>
      )}
    </div>
  );
}
