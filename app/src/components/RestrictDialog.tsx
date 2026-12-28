import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ApiRequestError, api } from '../api';
import { BAN_SCOPES, BAN_SCOPE_LABELS, isFullBan, type BanScope } from '@shared/shop-bans';
import { LoadFailed, Modal } from './ui';
import { Spinner } from './Spinner';
import { useToast } from './Feedback';

const SCOPE_HINTS: Record<BanScope, string> = {
  buy: 'No orders, bookings or offers, and no place in a waiting line. Orders already placed carry on.',
  message: 'No messages either way, like a block.',
  comment: 'No questions or comments on your items.',
};

/**
 * The shop keeping one person out: of everything (a full ban), or of the
 * parts the seller ticks (a partial one). Opens on what is set already.
 */
export function RestrictDialog({ userId, name, onClose, onDone }: {
  userId: string;
  name: string;
  onClose: () => void;
  onDone?: (scopes: BanScope[]) => void;
}) {
  const toast = useToast();
  const [scopes, setScopes] = useState<Set<BanScope> | null>(null);
  const [was, setWas] = useState<BanScope[]>([]);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Shown as a failure, not as "nothing ticked": saving that would lift what is there.
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    void api.shopBans().then(({ bans }) => {
      const mine = bans.find((ban) => ban.userId === userId);
      setWas(mine?.scopes ?? []);
      setScopes(new Set(mine?.scopes ?? []));
      setReason(mine?.reason ?? '');
    }).catch(() => setFailed(true));
  }, [userId]);
  useEffect(load, [load]);

  async function save(next: BanScope[]) {
    setBusy(true);
    setError(null);
    try {
      await api.setShopBan({ userId, scopes: next, reason: reason.trim() || undefined });
      toast(next.length === 0 ? `${name} can use your shop again.`
        : isFullBan(next) ? `${name} is banned from your shop.` : `${name} is restricted.`, 'ok');
      onDone?.(next);
      onClose();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save that.');
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (scopes) void save(BAN_SCOPES.filter((scope) => scopes.has(scope)));
  }

  return (
    <Modal title={`Restrict ${name}`} onClose={onClose}>
      {failed ? <LoadFailed what="what they are restricted from" onRetry={load} /> : !scopes ? <Spinner label="Loading" /> : (
        <form className="form" onSubmit={submit}>
          <p className="muted" style={{ margin: 0 }}>
            Choose what {name} cannot do with your shop. They are not told why.
          </p>
          <button type="button" className="btn btn--danger btn--block" disabled={busy}
            onClick={() => void save([...BAN_SCOPES])}>
            ⛔ Ban fully - buying, messages and comments
          </button>
          <p className="faint" style={{ margin: 0, textAlign: 'center' }}>or only some of it</p>
          {BAN_SCOPES.map((scope) => (
            <label key={scope} className="row" style={{ gap: 9, alignItems: 'flex-start' }}>
              <input type="checkbox" checked={scopes.has(scope)} onChange={(event) => {
                const next = new Set(scopes);
                if (event.target.checked) next.add(scope); else next.delete(scope);
                setScopes(next);
              }} />
              <span>
                <b>{BAN_SCOPE_LABELS[scope]}</b>
                <small className="faint" style={{ display: 'block' }}>{SCOPE_HINTS[scope]}</small>
              </span>
            </label>
          ))}
          <label className="field">
            <span>Note for yourself (optional)</span>
            <input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={200}
              placeholder="Fake payment claims, rude messages…" />
          </label>
          {error && <p className="notice notice--error">{error}</p>}
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <button type="submit" className="btn" disabled={busy}>
              {busy ? 'Saving…' : 'Save restrictions'}
            </button>
            {was.length > 0 && (
              <button type="button" className="btn btn--quiet" disabled={busy} onClick={() => void save([])}>
                Lift all
              </button>
            )}
          </div>
        </form>
      )}
    </Modal>
  );
}
