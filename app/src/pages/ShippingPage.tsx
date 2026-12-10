import { useEffect, useState } from 'react';
import type { AddressInput, ShippingAddress } from '@shared/shipping';
import { ApiRequestError, api, type AddressBook } from '../api';
import { Icon } from '../components/Icon';
import { AddressForm, AddressText, emptyAddressInput } from '../components/Shipping';
import { ErrorNotice, PageError, useConfirm } from '../components/ui';
import { PageLoading } from '../components/Feedback';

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
      setBook(await work());
      setEditing(null);
      setDone(said);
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

  const full = book.addresses.length >= book.max;
  return (
    <div className="stack shippage">
      {dialog}
      <header className="stack" style={{ gap: 4 }}>
        <h1>Shipping details</h1>
        <p className="muted" style={{ margin: 0 }}>
          Where sellers send your parcels. Keep up to {book.max} addresses; your default goes on every order, and you can
          pick another one for a single order before it ships.
        </p>
      </header>
      {done && <p className="notice notice--ok" role="status">{done}</p>}

      {editing ? (
        <section className="card card--pad">
          <h2 style={{ marginTop: 0 }}>{editing === 'new' ? 'New address' : `Edit ${editing.label}`}</h2>
          <AddressForm
            initial={editing === 'new' ? { ...emptyAddressInput(book.registered), isDefault: book.addresses.length === 0 } : editing}
            registeredPhone={book.registered.phone}
            onSave={save} onCancel={() => { setEditing(null); setError(null); }} busy={busy} error={error}
            canDefault={!(editing !== 'new' && editing.isDefault)} />
        </section>
      ) : (
        <>
          {error && <ErrorNotice message={error} />}
          {book.addresses.length === 0 ? (
            <section className="card card--pad shipempty">
              <span className="shipempty__icon" aria-hidden="true"><Icon name="truck" size={22} /></span>
              <b>No addresses yet</b>
              <p className="muted">Add where you want parcels delivered. Your registered phone number is filled in for you.</p>
            </section>
          ) : (
            <ul className="shiplist">
              {book.addresses.map((address) => (
                <li key={address.id} className={`card card--pad shipcard${address.isDefault ? ' is-default' : ''}`}>
                  <div className="shipcard__head">
                    <span className="shipcard__label">{address.label}</span>
                    {address.isDefault && <span className="badge badge--ok">Default</span>}
                  </div>
                  <AddressText address={address} />
                  <div className="shipcard__actions">
                    {!address.isDefault && (
                      <button type="button" className="btn btn--sm btn--quiet" disabled={busy}
                        onClick={() => void run(() => api.defaultAddress(address.id), `${address.label} is now your default.`)}>Make default</button>
                    )}
                    <button type="button" className="btn btn--sm btn--quiet" disabled={busy} onClick={() => setEditing(address)}>Edit</button>
                    <button type="button" className="btn btn--sm btn--quiet shipcard__remove" disabled={busy} onClick={() => void remove(address)}>Remove</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="btn" disabled={full} onClick={() => { setDone(null); setEditing('new'); }}>
            <Icon name="plus" size={15} /> {full ? `${book.max} addresses saved - remove one to add another` : 'Add a new address'}
          </button>
          <p className="muted shippage__count">{book.addresses.length} of {book.max} saved</p>
        </>
      )}
    </div>
  );
}
