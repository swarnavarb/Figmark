import { confirmSentence } from '../components/Ask';
import { useEffect, useState, type FormEvent } from 'react';
import { STORE_PERMISSIONS, STORE_PERMISSION_LABELS, type StorePermission } from '@shared/enums';
import type { StoreManager } from '@shared/models';
import type { StoreAccess } from '@shared/stores';
import { ApiRequestError, api } from '../api';
import { Avatar, ErrorNotice, Icon } from '../components/ui';
import { SkelInline } from '../components/PageSkeletons';

/* The shop console. Crew: who helps run the shop, and what each may do. */


/* ── People ─────────────────────────────────────────────────────────────── */

/**
 * Who else runs this shop, and what they may do.
 *
 * Separate rights rather than one "manager" switch, because the jobs are
 * different: whoever lists the items is often not whoever should see the
 * revenue, and neither of them should be handing out access.
 */
export function People({ store, onChanged }: { store: StoreAccess; onChanged: () => void | Promise<void> }) {
  const [managers, setManagers] = useState<StoreManager[] | null>(null);
  const [identifier, setIdentifier] = useState('');
  const [granted, setGranted] = useState<StorePermission[]>(['listings']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  useEffect(() => {
    void api
      .storefront()
      .then((result) => setManagers(result.storefront?.managers ?? []))
      .catch((err: unknown) =>
        setError(err instanceof ApiRequestError ? err.message : 'Could not load the people here.'),
      );
  }, [store.ownerId]);

  /** Whether it worked, so the caller only clears what was typed when it did. */
  async function run(fn: () => Promise<{ managers: StoreManager[] }>, message: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    setFlash(null);
    try {
      setManagers((await fn()).managers);
      setFlash(message);
      await onChanged();
      return true;
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not work.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  const toggle = (permission: StorePermission) =>
    setGranted((current) =>
      current.includes(permission)
        ? current.filter((entry) => entry !== permission)
        : [...current, permission],
    );

  const count = (managers?.length ?? 0) + 1;

  return (
    <div className="crewset">
      <section className="sfsec">
        <header className="sfsec__head crewset__head">
          <h3 className="sfsec__title">Team</h3>
          <p className="sfsec__note">{managers ? `${count} ${count === 1 ? 'person' : 'people'}` : <SkelInline w={64} />}</p>
        </header>
        <ul className="crewset__list">
          <li className="crewset__row">
            <Avatar name={store.name} size={40} />
            <div className="crewset__who">
              <span className="crewset__name">{store.isOwner ? 'You' : 'The owner'}</span>
              <span className="crewset__rights"><span className="crewset__chip crewset__chip--owner">Owner</span> Everything, and cannot be removed.</span>
            </div>
          </li>
          {(managers ?? []).map((manager) => (
            <li key={manager.userId} className="crewset__row">
              <Avatar name={manager.displayName} size={40} />
              <div className="crewset__who">
                <span className="crewset__name">{manager.displayName}</span>
                <span className="crewset__rights">
                  {manager.permissions.map((p) => <span key={p} className="crewset__chip">{STORE_PERMISSION_LABELS[p]}</span>)}
                </span>
              </div>
              <button type="button" className="crewset__remove" disabled={busy}
                aria-label={`Remove ${manager.displayName}`}
                onClick={async () => {
                  if (!await confirmSentence(`Remove ${manager.displayName} from this shop? They lose every right here at once.`)) return;
                  void run(
                    () => api.updateManager({ storeId: store.ownerId, identifier: manager.userId, remove: true }),
                    `${manager.displayName} removed.`,
                  );
                }}>
                Remove
              </button>
            </li>
          ))}
        </ul>
        {managers?.length === 0 && (
          <p className="crewset__empty">Nobody else yet. A shop runs fine with one person.</p>
        )}
      </section>

      <section className="sfsec">
        <header className="sfsec__head">
          <h3 className="sfsec__title">Add someone</h3>
          <p className="sfsec__note">Type @ and their username. They need a Figmark account already.</p>
        </header>
        <form className="sfsec__body" onSubmit={(event: FormEvent) => {
          event.preventDefault();
          if (busy || !identifier.trim() || granted.length === 0) return;
          void run(
            () => api.updateManager({ storeId: store.ownerId, identifier: identifier.trim(), permissions: granted }),
            'Added to the shop.',
          ).then((ok) => { if (ok) setIdentifier(''); });
        }}>
          <PersonPicker value={identifier} onChange={setIdentifier} />

          <div className="field" role="group" aria-labelledby="crewset-rights">
            <span id="crewset-rights">What they may do</span>
            <div className="crewset__picks">
              {STORE_PERMISSIONS.map((permission) => {
                const on = granted.includes(permission);
                return (
                  <button key={permission} type="button" aria-pressed={on}
                    className={`crewset__pick${on ? ' is-on' : ''}`} onClick={() => toggle(permission)}>
                    <span className="crewset__tick" aria-hidden="true">{on && <Icon name="check" size={12} />}</span>
                    {STORE_PERMISSION_LABELS[permission]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="crewset__foot">
            <span className="crewset__msg" role="status">
              {flash && <><Icon name="check" size={14} /> {flash}</>}
            </span>
            <button type="submit" className="btn" disabled={busy || !identifier.trim() || granted.length === 0}>
              {busy ? 'Saving…' : 'Add to shop'}
            </button>
          </div>
          {error && <ErrorNotice message={error} />}
        </form>
      </section>
    </div>
  );
}

/**
 * Who to add, found by @username as it is typed. People only: a shop's handle
 * is not somebody who can be handed rights. An email or phone still works.
 */
function PersonPicker({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  const [matches, setMatches] = useState<{ id: string; name: string; handle: string }[]>([]);
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState(false);
  const query = /^@([a-z0-9][a-z0-9_.]{0,29})$/i.exec(value.trim())?.[1] ?? null;

  useEffect(() => {
    if (!query) { setMatches([]); return; }
    let live = true;
    const timer = window.setTimeout(() => {
      api.socialSearch(query).then((found) => {
        if (!live) return;
        const word = query.toLowerCase();
        setMatches(found.people
          .filter((row): row is typeof row & { handle: string } => Boolean(row.handle))
          .map((row) => ({ id: row.id, name: row.name, handle: row.handle }))
          .sort((a, b) => Number(!a.handle.toLowerCase().startsWith(word)) - Number(!b.handle.toLowerCase().startsWith(word)))
          .slice(0, 6));
        setAt(0);
      }).catch(() => live && setMatches([]));
    }, 160);
    return () => { live = false; window.clearTimeout(timer); };
  }, [query]);

  // Picked already: nothing left to suggest.
  const exact = matches.length === 1 && `@${matches[0]!.handle}`.toLowerCase() === value.trim().toLowerCase();
  const shown = open && query !== null && matches.length > 0 && !exact;
  const pick = (handle: string) => { onChange(`@${handle}`); setOpen(false); };

  return (
    <div className="field crewpick">
      <label htmlFor="crewpick-input">Who</label>
      <input id="crewpick-input" value={value} placeholder="@username"
        autoCapitalize="off" autoCorrect="off" spellCheck={false} autoComplete="off"
        role="combobox" aria-expanded={shown} aria-controls="crewpick-list" aria-autocomplete="list"
        onFocus={() => setOpen(true)} onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { onChange(e.target.value); setOpen(true); }}
        onKeyDown={(e) => {
          if (!shown) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setAt((at + 1) % matches.length); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((at - 1 + matches.length) % matches.length); }
          else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(matches[at]!.handle); }
          else if (e.key === 'Escape') setOpen(false);
        }} />
      {shown && (
        <ul id="crewpick-list" className="crewpick__list" role="listbox">
          {matches.map((match, index) => (
            <li key={match.id} role="option" aria-selected={index === at}
              className={`crewpick__row${index === at ? ' is-on' : ''}`}
              onMouseDown={(e) => { e.preventDefault(); pick(match.handle); }}>
              <Avatar name={match.name} size={30} />
              <span className="crewpick__who">
                <b>{match.name}</b>
                <span>@{match.handle}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <span className="field__hint">Or the email or phone they signed up with.</span>
    </div>
  );
}
